//go:build windows && !production

package main

import (
	"syscall"
	"unsafe"
)

// init detaches any standalone console window if a developer compiled the binary
// with a bare `go build` command (omitting `-ldflags "-H windowsgui"`).
// When built via `wails3 build`, `task build`, `task package`, or `build-windows.bat`,
// `-tags production -ldflags "-w -s -H windowsgui"` sets the PE header directly to
// IMAGE_SUBSYSTEM_WINDOWS_GUI so Windows never creates a console window at all.
func init() {
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	getConsoleWindow := kernel32.NewProc("GetConsoleWindow")
	hwnd, _, _ := getConsoleWindow.Call()
	if hwnd == 0 {
		return
	}

	getConsoleProcessList := kernel32.NewProc("GetConsoleProcessList")
	var pids [2]uint32
	count, _, _ := getConsoleProcessList.Call(uintptr(unsafe.Pointer(&pids[0])), 2)
	if count <= 1 {
		user32 := syscall.NewLazyDLL("user32.dll")
		showWindow := user32.NewProc("ShowWindow")
		_, _, _ = showWindow.Call(hwnd, 0) // SW_HIDE

		freeConsole := kernel32.NewProc("FreeConsole")
		_, _, _ = freeConsole.Call()
	}
}
