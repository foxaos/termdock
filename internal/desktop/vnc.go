package desktop

import (
	"bytes"
	"compress/zlib"
	"crypto/des"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"io"
	"math/bits"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"termdock/internal/models"
)

const (
	rfbEncodingRaw         int32 = 0
	rfbEncodingCopyRect    int32 = 1
	rfbEncodingZlib        int32 = 6
	rfbEncodingDesktopSize int32 = -223
	maxRFBDimension        int   = 8192
)

// zStreamBuffer implements io.Reader and io.ByteReader (flate.Reader) so compress/zlib
// can decode continuous Z_SYNC_FLUSH chunks across RFB Zlib rectangles without buffering ahead into EOF.
type zStreamBuffer struct {
	buf bytes.Buffer
}

func (z *zStreamBuffer) Feed(p []byte) {
	z.buf.Write(p)
}

func (z *zStreamBuffer) Read(p []byte) (int, error) {
	if z.buf.Len() == 0 {
		return 0, io.ErrUnexpectedEOF
	}
	return z.buf.Read(p)
}

func (z *zStreamBuffer) ReadByte() (byte, error) {
	if z.buf.Len() == 0 {
		return 0, io.ErrUnexpectedEOF
	}
	return z.buf.ReadByte()
}

// VNCClient implements a pure-Go RFC 6143 (RFB 3.3 / 3.7 / 3.8) interactive desktop client.
type VNCClient struct {
	desktopID   string
	conn        net.Conn
	desktopName string
	width       atomic.Int32
	height      atomic.Int32
	quality     atomic.Int32

	fb   *image.RGBA
	zbuf *zStreamBuffer
	zr   io.ReadCloser

	writeMu sync.Mutex
	closeMu sync.Mutex
	closed  bool

	onFrame     func(ev models.DesktopFrameEvent)
	onClipboard func(desktopID string, text string)
	onClose     func(desktopID string, reason string)
}

// ConnectVNC dials an RFB/VNC server, performs security handshake and pixel negotiation,
// and starts streaming dirty-region JPEG patches.
func ConnectVNC(
	desktopID string,
	addr string,
	password string,
	initialQuality int,
	onFrame func(ev models.DesktopFrameEvent),
	onClipboard func(desktopID string, text string),
	onClose func(desktopID string, reason string),
) (*VNCClient, error) {
	conn, err := net.DialTimeout("tcp", addr, 12*time.Second)
	if err != nil {
		return nil, fmt.Errorf("连接 VNC 服务失败 (%s): %w", addr, err)
	}
	if tcpConn, ok := conn.(*net.TCPConn); ok {
		_ = tcpConn.SetNoDelay(true)
		_ = tcpConn.SetKeepAlive(true)
		_ = tcpConn.SetKeepAlivePeriod(25 * time.Second)
	}

	_ = conn.SetDeadline(time.Now().Add(15 * time.Second))

	// 1. ProtocolVersion handshake (12 bytes: "RFB xxx.yyy\n")
	var verBuf [12]byte
	if _, err := io.ReadFull(conn, verBuf[:]); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("读取 VNC 协议版本失败: %w", err)
	}
	verStr := string(verBuf[:])
	if !strings.HasPrefix(verStr, "RFB ") {
		_ = conn.Close()
		return nil, fmt.Errorf("目标端口不是有效的 VNC (RFB) 服务: %q", strings.TrimSpace(verStr))
	}

	var major, minor int
	_, _ = fmt.Sscanf(verStr, "RFB %03d.%03d", &major, &minor)

	protoMinor := 3
	replyVer := "RFB 003.003\n"
	if major > 3 || (major == 3 && minor >= 8) {
		protoMinor = 8
		replyVer = "RFB 003.008\n"
	} else if major == 3 && minor == 7 {
		protoMinor = 7
		replyVer = "RFB 003.007\n"
	}

	if _, err := conn.Write([]byte(replyVer)); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("发送 VNC 协议版本握手失败: %w", err)
	}

	// 2. Security handshake
	if err := negotiateVNCSecurity(conn, protoMinor, password); err != nil {
		_ = conn.Close()
		return nil, err
	}

	// 3. ClientInit (shared-flag = 1)
	if _, err := conn.Write([]byte{1}); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("发送 VNC ClientInit 失败: %w", err)
	}

	// 4. ServerInit: width(2) + height(2) + pixelFormat(16) + nameLen(4) + name
	var initHdr [20]byte
	if _, err := io.ReadFull(conn, initHdr[:]); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("读取 VNC 桌面参数失败: %w", err)
	}
	fbWidth := int(binary.BigEndian.Uint16(initHdr[0:2]))
	fbHeight := int(binary.BigEndian.Uint16(initHdr[2:4]))
	if fbWidth <= 0 || fbHeight <= 0 || fbWidth > maxRFBDimension || fbHeight > maxRFBDimension {
		_ = conn.Close()
		return nil, fmt.Errorf("异常的远程桌面分辨率: %dx%d", fbWidth, fbHeight)
	}
	desktopName, err := readRFBString(conn, 4096)
	if err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("读取 VNC 桌面名称失败: %w", err)
	}

	// Clear handshake deadline for persistent streaming
	_ = conn.SetDeadline(time.Time{})

	if initialQuality < 35 || initialQuality > 95 {
		initialQuality = 75
	}

	client := &VNCClient{
		desktopID:   desktopID,
		conn:        conn,
		desktopName: desktopName,
		fb:          image.NewRGBA(image.Rect(0, 0, fbWidth, fbHeight)),
		zbuf:        &zStreamBuffer{},
		onFrame:     onFrame,
		onClipboard: onClipboard,
		onClose:     onClose,
	}
	client.width.Store(int32(fbWidth))
	client.height.Store(int32(fbHeight))
	client.quality.Store(int32(initialQuality))

	// 5. Configure 32-bit little-endian RGBX matching Go image.RGBA memory layout [R, G, B, X]
	if err := client.sendSetPixelFormat(); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if err := client.sendSetEncodings(); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if err := client.RequestFullFrame(); err != nil {
		_ = conn.Close()
		return nil, err
	}

	go client.readLoop()
	return client, nil
}

func negotiateVNCSecurity(conn net.Conn, protoMinor int, password string) error {
	if protoMinor >= 7 {
		var countBuf [1]byte
		if _, err := io.ReadFull(conn, countBuf[:]); err != nil {
			return fmt.Errorf("读取 VNC 安全类型失败: %w", err)
		}
		count := int(countBuf[0])
		if count == 0 {
			reason, _ := readRFBString(conn, 4096)
			return fmt.Errorf("VNC 服务器拒绝连接: %s", reason)
		}
		secTypes := make([]byte, count)
		if _, err := io.ReadFull(conn, secTypes); err != nil {
			return fmt.Errorf("读取 VNC 安全类型列表失败: %w", err)
		}

		hasNone := false
		hasVNCAuth := false
		for _, t := range secTypes {
			if t == 1 {
				hasNone = true
			} else if t == 2 {
				hasVNCAuth = true
			}
		}

		var chosen byte
		switch {
		case hasVNCAuth && (password != "" || !hasNone):
			chosen = 2
		case hasNone:
			chosen = 1
		default:
			return fmt.Errorf(
				"VNC 服务端要求专有加密认证类型 %v（不支持标准 VNC 密码认证），建议改用 RDP(3389) 或在服务器端配置 TigerVNC / x11vnc 标准认证",
				secTypes,
			)
		}

		if _, err := conn.Write([]byte{chosen}); err != nil {
			return fmt.Errorf("发送 VNC 安全类型选择失败: %w", err)
		}

		if chosen == 2 {
			if err := performVNCChallenge(conn, password); err != nil {
				return err
			}
			return readSecurityResult(conn, protoMinor)
		}
		// chosen == 1 (None): RFB 3.8 sends SecurityResult; RFB 3.7 skips directly to ClientInit
		if protoMinor >= 8 {
			return readSecurityResult(conn, protoMinor)
		}
		return nil
	}

	// RFB 3.3
	var secType uint32
	if err := binary.Read(conn, binary.BigEndian, &secType); err != nil {
		return fmt.Errorf("读取 VNC 3.3 安全类型失败: %w", err)
	}
	switch secType {
	case 0:
		reason, _ := readRFBString(conn, 4096)
		return fmt.Errorf("VNC 服务器拒绝连接: %s", reason)
	case 1:
		return nil
	case 2:
		if err := performVNCChallenge(conn, password); err != nil {
			return err
		}
		return readSecurityResult(conn, protoMinor)
	default:
		return fmt.Errorf("不支持的 VNC 3.3 认证类型 (%d)", secType)
	}
}

func performVNCChallenge(conn net.Conn, password string) error {
	var challenge [16]byte
	if _, err := io.ReadFull(conn, challenge[:]); err != nil {
		return fmt.Errorf("读取 VNC 认证挑战码失败: %w", err)
	}
	var key [8]byte
	pwBytes := []byte(password)
	for i := 0; i < 8 && i < len(pwBytes); i++ {
		key[i] = bits.Reverse8(pwBytes[i])
	}
	block, err := des.NewCipher(key[:])
	if err != nil {
		return fmt.Errorf("初始化 VNC DES 密码器失败: %w", err)
	}
	var response [16]byte
	block.Encrypt(response[0:8], challenge[0:8])
	block.Encrypt(response[8:16], challenge[8:16])

	if _, err := conn.Write(response[:]); err != nil {
		return fmt.Errorf("发送 VNC 认证响应失败: %w", err)
	}
	return nil
}

func readSecurityResult(conn net.Conn, protoMinor int) error {
	var status uint32
	if err := binary.Read(conn, binary.BigEndian, &status); err != nil {
		return fmt.Errorf("读取 VNC 认证结果失败: %w", err)
	}
	if status == 0 {
		return nil
	}
	if protoMinor >= 8 {
		reason, _ := readRFBString(conn, 4096)
		if reason != "" {
			return fmt.Errorf("VNC 认证失败: %s", reason)
		}
	}
	return errors.New("VNC 密码认证失败，请检查远程桌面密码")
}

func readRFBString(r io.Reader, maxLen uint32) (string, error) {
	var length uint32
	if err := binary.Read(r, binary.BigEndian, &length); err != nil {
		return "", err
	}
	if length == 0 {
		return "", nil
	}
	readLen := length
	if readLen > maxLen {
		readLen = maxLen
	}
	buf := make([]byte, readLen)
	if _, err := io.ReadFull(r, buf); err != nil {
		return "", err
	}
	if length > readLen {
		_, _ = io.CopyN(io.Discard, r, int64(length-readLen))
	}
	return string(buf), nil
}

// Width returns the negotiated remote desktop width.
func (c *VNCClient) Width() int {
	return int(c.width.Load())
}

// Height returns the negotiated remote desktop height.
func (c *VNCClient) Height() int {
	return int(c.height.Load())
}

// DesktopName returns the server-reported VNC desktop title.
func (c *VNCClient) DesktopName() string {
	return c.desktopName
}

// SetQuality adjusts JPEG patch quality dynamically (35..95).
func (c *VNCClient) SetQuality(q int) {
	if q < 35 {
		q = 35
	} else if q > 95 {
		q = 95
	}
	c.quality.Store(int32(q))
}

func (c *VNCClient) sendSetPixelFormat() error {
	var msg [20]byte
	msg[0] = 0  // SetPixelFormat
	msg[4] = 32 // bits-per-pixel
	msg[5] = 24 // depth
	msg[6] = 0  // little-endian
	msg[7] = 1  // true-colour
	binary.BigEndian.PutUint16(msg[8:10], 255)
	binary.BigEndian.PutUint16(msg[10:12], 255)
	binary.BigEndian.PutUint16(msg[12:14], 255)
	msg[14] = 0  // red-shift = 0 -> byte 0 (R)
	msg[15] = 8  // green-shift = 8 -> byte 1 (G)
	msg[16] = 16 // blue-shift = 16 -> byte 2 (B)

	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err := c.conn.Write(msg[:])
	return err
}

func (c *VNCClient) sendSetEncodings() error {
	encodings := []int32{
		rfbEncodingZlib,
		rfbEncodingCopyRect,
		rfbEncodingRaw,
		rfbEncodingDesktopSize,
	}
	buf := make([]byte, 4+4*len(encodings))
	buf[0] = 2 // SetEncodings
	binary.BigEndian.PutUint16(buf[2:4], uint16(len(encodings)))
	for i, enc := range encodings {
		binary.BigEndian.PutUint32(buf[4+i*4:8+i*4], uint32(enc))
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err := c.conn.Write(buf)
	return err
}

func (c *VNCClient) sendFramebufferUpdateRequest(incremental bool) error {
	var msg [10]byte
	msg[0] = 3 // FramebufferUpdateRequest
	if incremental {
		msg[1] = 1
	} else {
		msg[1] = 0
	}
	w := uint16(c.width.Load())
	h := uint16(c.height.Load())
	binary.BigEndian.PutUint16(msg[2:4], 0)
	binary.BigEndian.PutUint16(msg[4:6], 0)
	binary.BigEndian.PutUint16(msg[6:8], w)
	binary.BigEndian.PutUint16(msg[8:10], h)

	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err := c.conn.Write(msg[:])
	return err
}

// RequestFullFrame asks the VNC server to send a complete non-incremental screen refresh.
func (c *VNCClient) RequestFullFrame() error {
	return c.sendFramebufferUpdateRequest(false)
}

// SendPointer sends an RFB PointerEvent (mouse move, button press/release, or wheel).
func (c *VNCClient) SendPointer(buttonMask uint8, x, y int) error {
	maxW := int(c.width.Load())
	maxH := int(c.height.Load())
	if x < 0 {
		x = 0
	} else if maxW > 0 && x >= maxW {
		x = maxW - 1
	}
	if y < 0 {
		y = 0
	} else if maxH > 0 && y >= maxH {
		y = maxH - 1
	}

	var msg [6]byte
	msg[0] = 5 // PointerEvent
	msg[1] = buttonMask
	binary.BigEndian.PutUint16(msg[2:4], uint16(x))
	binary.BigEndian.PutUint16(msg[4:6], uint16(y))

	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err := c.conn.Write(msg[:])
	return err
}

// SendKey sends an RFB KeyEvent with an X11 keysym.
func (c *VNCClient) SendKey(keysym uint32, down bool) error {
	var msg [8]byte
	msg[0] = 4 // KeyEvent
	if down {
		msg[1] = 1
	}
	binary.BigEndian.PutUint32(msg[4:8], keysym)

	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err := c.conn.Write(msg[:])
	return err
}

// SendClipboard sends local text into the remote VNC clipboard (ClientCutText).
func (c *VNCClient) SendClipboard(text string) error {
	data := []byte(text)
	buf := make([]byte, 8+len(data))
	buf[0] = 6 // ClientCutText
	binary.BigEndian.PutUint32(buf[4:8], uint32(len(data)))
	copy(buf[8:], data)

	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err := c.conn.Write(buf)
	return err
}

func (c *VNCClient) readLoop() {
	reason := "远程桌面连接已关闭"
	defer func() {
		c.closeInternal(reason)
	}()

	var msgType [1]byte
	for {
		if _, err := io.ReadFull(c.conn, msgType[:]); err != nil {
			if !errors.Is(err, io.EOF) && !errors.Is(err, net.ErrClosed) {
				reason = fmt.Sprintf("VNC 连接中断: %v", err)
			}
			return
		}

		switch msgType[0] {
		case 0: // FramebufferUpdate
			resized, err := c.handleFramebufferUpdate()
			if err != nil {
				reason = fmt.Sprintf("读取桌面画面失败: %v", err)
				return
			}
			if resized {
				// Request a full non-incremental refresh immediately after desktop resize
				if err := c.sendFramebufferUpdateRequest(false); err != nil {
					return
				}
				continue
			}
			// Pace at ~28 FPS max so WebView2 event bridge stays responsive
			time.Sleep(35 * time.Millisecond)
			if err := c.sendFramebufferUpdateRequest(true); err != nil {
				return
			}

		case 1: // SetColourMapEntries
			var hdr [5]byte
			if _, err := io.ReadFull(c.conn, hdr[:]); err != nil {
				return
			}
			numColours := int64(binary.BigEndian.Uint16(hdr[3:5]))
			if _, err := io.CopyN(io.Discard, c.conn, numColours*6); err != nil {
				return
			}

		case 2: // Bell
			// No payload

		case 3: // ServerCutText
			var pad [3]byte
			if _, err := io.ReadFull(c.conn, pad[:]); err != nil {
				return
			}
			text, err := readRFBString(c.conn, 1024*1024)
			if err != nil {
				return
			}
			if c.onClipboard != nil && text != "" {
				c.onClipboard(c.desktopID, text)
			}

		default:
			reason = fmt.Sprintf("收到未知的 VNC 消息类型 (%d)", msgType[0])
			return
		}
	}
}

func (c *VNCClient) handleFramebufferUpdate() (bool, error) {
	var hdr [3]byte
	if _, err := io.ReadFull(c.conn, hdr[:]); err != nil {
		return false, err
	}
	numRects := int(binary.BigEndian.Uint16(hdr[1:3]))
	if numRects == 0 {
		return false, nil
	}

	fbW := c.fb.Bounds().Dx()
	fbH := c.fb.Bounds().Dy()
	minX, minY := fbW, fbH
	maxX, maxY := 0, 0
	hasDirty := false
	resized := false

	markDirty := func(x, y, w, h int) {
		if w <= 0 || h <= 0 {
			return
		}
		if x < 0 {
			x = 0
		}
		if y < 0 {
			y = 0
		}
		ex := x + w
		ey := y + h
		if ex > c.fb.Bounds().Dx() {
			ex = c.fb.Bounds().Dx()
		}
		if ey > c.fb.Bounds().Dy() {
			ey = c.fb.Bounds().Dy()
		}
		if ex <= x || ey <= y {
			return
		}
		if x < minX {
			minX = x
		}
		if y < minY {
			minY = y
		}
		if ex > maxX {
			maxX = ex
		}
		if ey > maxY {
			maxY = ey
		}
		hasDirty = true
	}

	var rectHdr [12]byte
	for i := 0; i < numRects; i++ {
		if _, err := io.ReadFull(c.conn, rectHdr[:]); err != nil {
			return false, err
		}
		rx := int(binary.BigEndian.Uint16(rectHdr[0:2]))
		ry := int(binary.BigEndian.Uint16(rectHdr[2:4]))
		rw := int(binary.BigEndian.Uint16(rectHdr[4:6]))
		rh := int(binary.BigEndian.Uint16(rectHdr[6:8]))
		enc := int32(binary.BigEndian.Uint32(rectHdr[8:12]))

		switch enc {
		case rfbEncodingDesktopSize:
			if rw > 0 && rh > 0 && rw <= maxRFBDimension && rh <= maxRFBDimension {
				c.fb = image.NewRGBA(image.Rect(0, 0, rw, rh))
				c.width.Store(int32(rw))
				c.height.Store(int32(rh))
				minX, minY = rw, rh
				maxX, maxY = 0, 0
				hasDirty = false
				resized = true
			}

		case rfbEncodingRaw:
			if rw <= 0 || rh <= 0 {
				continue
			}
			if rw > maxRFBDimension || rh > maxRFBDimension {
				return false, fmt.Errorf("异常的 Raw 矩形尺寸: %dx%d", rw, rh)
			}
			rawBytes := rw * rh * 4
			buf := make([]byte, rawBytes)
			if _, err := io.ReadFull(c.conn, buf); err != nil {
				return false, err
			}
			c.blitRawPixels(rx, ry, rw, rh, buf)
			markDirty(rx, ry, rw, rh)

		case rfbEncodingZlib:
			var compLen uint32
			if err := binary.Read(c.conn, binary.BigEndian, &compLen); err != nil {
				return false, err
			}
			if compLen > 64*1024*1024 {
				return false, fmt.Errorf("Zlib 数据块过大 (%d bytes)", compLen)
			}
			compBuf := make([]byte, compLen)
			if _, err := io.ReadFull(c.conn, compBuf); err != nil {
				return false, err
			}
			if rw <= 0 || rh <= 0 {
				continue
			}
			if rw > maxRFBDimension || rh > maxRFBDimension {
				return false, fmt.Errorf("异常的 Zlib 矩形尺寸: %dx%d", rw, rh)
			}
			rawBytes := rw * rh * 4
			c.zbuf.Feed(compBuf)
			if c.zr == nil {
				zr, err := zlib.NewReader(c.zbuf)
				if err != nil {
					return false, fmt.Errorf("初始化 Zlib 解码流失败: %w", err)
				}
				c.zr = zr
			}
			rawBuf := make([]byte, rawBytes)
			if _, err := io.ReadFull(c.zr, rawBuf); err != nil {
				return false, fmt.Errorf("解码 Zlib 画面矩形失败: %w", err)
			}
			c.blitRawPixels(rx, ry, rw, rh, rawBuf)
			markDirty(rx, ry, rw, rh)

		case rfbEncodingCopyRect:
			var srcBuf [4]byte
			if _, err := io.ReadFull(c.conn, srcBuf[:]); err != nil {
				return false, err
			}
			if rw <= 0 || rh <= 0 || rw > maxRFBDimension || rh > maxRFBDimension {
				continue
			}
			srcX := int(binary.BigEndian.Uint16(srcBuf[0:2]))
			srcY := int(binary.BigEndian.Uint16(srcBuf[2:4]))
			c.blitCopyRect(srcX, srcY, rx, ry, rw, rh)
			markDirty(rx, ry, rw, rh)

		default:
			return false, fmt.Errorf("未协商的 VNC 编码格式 (%d)", enc)
		}
	}

	if hasDirty && c.onFrame != nil && maxX > minX && maxY > minY {
		dirtyRect := image.Rect(minX, minY, maxX, maxY)
		subImg := c.fb.SubImage(dirtyRect)
		var jbuf bytes.Buffer
		q := int(c.quality.Load())
		if err := jpeg.Encode(&jbuf, subImg, &jpeg.Options{Quality: q}); err == nil {
			c.onFrame(models.DesktopFrameEvent{
				DesktopID:  c.desktopID,
				FullWidth:  c.fb.Bounds().Dx(),
				FullHeight: c.fb.Bounds().Dy(),
				X:          minX,
				Y:          minY,
				Width:      dirtyRect.Dx(),
				Height:     dirtyRect.Dy(),
				Format:     "jpeg",
				Data:       base64.StdEncoding.EncodeToString(jbuf.Bytes()),
			})
		}
	}
	return resized, nil
}

func (c *VNCClient) blitRawPixels(rx, ry, rw, rh int, src []byte) {
	fbW := c.fb.Bounds().Dx()
	fbH := c.fb.Bounds().Dy()
	rowBytes := rw * 4

	for row := 0; row < rh; row++ {
		dy := ry + row
		if dy < 0 || dy >= fbH {
			continue
		}
		srcRowStart := row * rowBytes
		for col := 0; col < rw; col++ {
			dx := rx + col
			if dx < 0 || dx >= fbW {
				continue
			}
			si := srcRowStart + col*4
			di := dy*c.fb.Stride + dx*4
			c.fb.Pix[di+0] = src[si+0]
			c.fb.Pix[di+1] = src[si+1]
			c.fb.Pix[di+2] = src[si+2]
			c.fb.Pix[di+3] = 255
		}
	}
}

func (c *VNCClient) blitCopyRect(srcX, srcY, dstX, dstY, rw, rh int) {
	if rw <= 0 || rh <= 0 {
		return
	}
	fbW := c.fb.Bounds().Dx()
	fbH := c.fb.Bounds().Dy()
	tmp := make([]byte, rw*rh*4)

	for row := 0; row < rh; row++ {
		sy := srcY + row
		if sy < 0 || sy >= fbH {
			continue
		}
		for col := 0; col < rw; col++ {
			sx := srcX + col
			if sx < 0 || sx >= fbW {
				continue
			}
			si := sy*c.fb.Stride + sx*4
			ti := (row*rw + col) * 4
			copy(tmp[ti:ti+4], c.fb.Pix[si:si+4])
		}
	}

	for row := 0; row < rh; row++ {
		dy := dstY + row
		if dy < 0 || dy >= fbH {
			continue
		}
		for col := 0; col < rw; col++ {
			dx := dstX + col
			if dx < 0 || dx >= fbW {
				continue
			}
			ti := (row*rw + col) * 4
			di := dy*c.fb.Stride + dx*4
			copy(c.fb.Pix[di:di+4], tmp[ti:ti+4])
		}
	}
}

func (c *VNCClient) closeInternal(reason string) {
	c.closeMu.Lock()
	already := c.closed
	c.closed = true
	c.closeMu.Unlock()

	if already {
		return
	}
	if c.zr != nil {
		_ = c.zr.Close()
	}
	_ = c.conn.Close()
	if c.onClose != nil {
		c.onClose(c.desktopID, reason)
	}
}

// Close disconnects the VNC client cleanly.
func (c *VNCClient) Close() {
	c.closeInternal("用户主动断开远程桌面")
}
