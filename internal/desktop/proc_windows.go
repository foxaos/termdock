//go:build windows

package desktop

import (
	"os/exec"
	"syscall"
)

// createNoWindow (CREATE_NO_WINDOW = 0x08000000) prevents Windows 10/11
// (especially when Windows Terminal wt.exe is configured as the default terminal)
// from spawning a visible console window when a GUI subsystem (-H windowsgui)
// process invokes console helpers such as cmdkey.exe.
const createNoWindow = 0x08000000

func hideWindow(cmd *exec.Cmd) {
	if cmd == nil {
		return
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: createNoWindow,
	}
}
