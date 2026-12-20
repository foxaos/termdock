package desktop

import (
	"fmt"
	"io"
	"net"
	"sync"

	"golang.org/x/crypto/ssh"
)

// LocalTunnel forwards a local loopback TCP listener (127.0.0.1:ephemeral)
// through an SSH client to a remote target host:port.
type LocalTunnel struct {
	listener   net.Listener
	sshClient  *ssh.Client
	ownsClient bool
	remoteAddr string

	mu     sync.Mutex
	closed bool
	conns  map[net.Conn]struct{}
}

// StartLocalTunnel binds a local loopback port on 127.0.0.1 and forwards incoming
// TCP connections over sshClient to remoteHost:remotePort.
func StartLocalTunnel(sshClient *ssh.Client, ownsClient bool, remoteHost string, remotePort int) (*LocalTunnel, error) {
	if sshClient == nil {
		return nil, fmt.Errorf("SSH 隧道客户端为空")
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		if ownsClient {
			_ = sshClient.Close()
		}
		return nil, fmt.Errorf("启动本地 SSH 转发监听失败: %w", err)
	}

	t := &LocalTunnel{
		listener:   ln,
		sshClient:  sshClient,
		ownsClient: ownsClient,
		remoteAddr: net.JoinHostPort(remoteHost, fmt.Sprintf("%d", remotePort)),
		conns:      make(map[net.Conn]struct{}),
	}
	go t.acceptLoop()
	return t, nil
}

// LocalAddr returns the bound 127.0.0.1:port address.
func (t *LocalTunnel) LocalAddr() string {
	return t.listener.Addr().String()
}

func (t *LocalTunnel) acceptLoop() {
	for {
		localConn, err := t.listener.Accept()
		if err != nil {
			return
		}
		t.mu.Lock()
		if t.closed {
			t.mu.Unlock()
			_ = localConn.Close()
			return
		}
		t.conns[localConn] = struct{}{}
		t.mu.Unlock()

		go t.handleConn(localConn)
	}
}

func (t *LocalTunnel) handleConn(localConn net.Conn) {
	defer func() {
		t.mu.Lock()
		delete(t.conns, localConn)
		t.mu.Unlock()
		_ = localConn.Close()
	}()

	remoteConn, err := t.sshClient.Dial("tcp", t.remoteAddr)
	if err != nil {
		return
	}
	defer remoteConn.Close()

	done := make(chan struct{}, 2)
	go func() {
		_, _ = io.Copy(remoteConn, localConn)
		done <- struct{}{}
	}()
	go func() {
		_, _ = io.Copy(localConn, remoteConn)
		done <- struct{}{}
	}()
	<-done
}

// Close tears down the local listener, active forwarded sockets, and owned SSH client.
func (t *LocalTunnel) Close() {
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return
	}
	t.closed = true
	conns := make([]net.Conn, 0, len(t.conns))
	for c := range t.conns {
		conns = append(conns, c)
	}
	t.conns = make(map[net.Conn]struct{})
	t.mu.Unlock()

	_ = t.listener.Close()
	for _, c := range conns {
		_ = c.Close()
	}
	if t.ownsClient && t.sshClient != nil {
		_ = t.sshClient.Close()
	}
}
