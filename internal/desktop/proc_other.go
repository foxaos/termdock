//go:build !windows

package desktop

import "os/exec"

func hideWindow(_ *exec.Cmd) {}
