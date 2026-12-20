import type React from 'react';

// Standard X11 Keysym constants for RFB / VNC (RFC 6143 Section 7.5.4)
export const KEYSYM = {
  BackSpace: 0xff08,
  Tab: 0xff09,
  Return: 0xff0d,
  Pause: 0xff13,
  Scroll_Lock: 0xff14,
  Sys_Req: 0xff15,
  Escape: 0xff1b,
  Delete: 0xffff,

  Home: 0xff50,
  Left: 0xff51,
  Up: 0xff52,
  Right: 0xff53,
  Down: 0xff54,
  Page_Up: 0xff55,
  Page_Down: 0xff56,
  End: 0xff57,
  Insert: 0xff63,
  Menu: 0xff67,
  Num_Lock: 0xff7f,

  F1: 0xffbe,
  F2: 0xffbf,
  F3: 0xffc0,
  F4: 0xffc1,
  F5: 0xffc2,
  F6: 0xffc3,
  F7: 0xffc4,
  F8: 0xffc5,
  F9: 0xffc6,
  F10: 0xffc7,
  F11: 0xffc8,
  F12: 0xffc9,

  Shift_L: 0xffe1,
  Shift_R: 0xffe2,
  Control_L: 0xffe3,
  Control_R: 0xffe4,
  Caps_Lock: 0xffe5,
  Alt_L: 0xffe9,
  Alt_R: 0xffea,
  Super_L: 0xffeb,
  Super_R: 0xffec,
} as const;

const CODE_TO_MODIFIER: Record<string, number> = {
  ShiftLeft: KEYSYM.Shift_L,
  ShiftRight: KEYSYM.Shift_R,
  ControlLeft: KEYSYM.Control_L,
  ControlRight: KEYSYM.Control_R,
  AltLeft: KEYSYM.Alt_L,
  AltRight: KEYSYM.Alt_R,
  MetaLeft: KEYSYM.Super_L,
  MetaRight: KEYSYM.Super_R,
};

export function isModifierKeyEvent(e: React.KeyboardEvent | KeyboardEvent): boolean {
  return Boolean(
    CODE_TO_MODIFIER[e.code] ||
      e.key === 'Shift' ||
      e.key === 'Control' ||
      e.key === 'Alt' ||
      e.key === 'Meta' ||
      e.key === 'OS'
  );
}

const KEY_TO_SPECIAL: Record<string, number> = {
  Backspace: KEYSYM.BackSpace,
  Tab: KEYSYM.Tab,
  Enter: KEYSYM.Return,
  Escape: KEYSYM.Escape,
  Delete: KEYSYM.Delete,
  Insert: KEYSYM.Insert,
  Home: KEYSYM.Home,
  End: KEYSYM.End,
  PageUp: KEYSYM.Page_Up,
  PageDown: KEYSYM.Page_Down,
  ArrowLeft: KEYSYM.Left,
  ArrowUp: KEYSYM.Up,
  ArrowRight: KEYSYM.Right,
  ArrowDown: KEYSYM.Down,
  Pause: KEYSYM.Pause,
  ScrollLock: KEYSYM.Scroll_Lock,
  CapsLock: KEYSYM.Caps_Lock,
  NumLock: KEYSYM.Num_Lock,
  ContextMenu: KEYSYM.Menu,
  F1: KEYSYM.F1,
  F2: KEYSYM.F2,
  F3: KEYSYM.F3,
  F4: KEYSYM.F4,
  F5: KEYSYM.F5,
  F6: KEYSYM.F6,
  F7: KEYSYM.F7,
  F8: KEYSYM.F8,
  F9: KEYSYM.F9,
  F10: KEYSYM.F10,
  F11: KEYSYM.F11,
  F12: KEYSYM.F12,
};

/**
 * Maps a browser KeyboardEvent to an X11 keysym suitable for VNC/RFB KeyEvent.
 */
export function keyboardEventToKeysym(e: React.KeyboardEvent | KeyboardEvent): number | null {
  if (CODE_TO_MODIFIER[e.code]) {
    return CODE_TO_MODIFIER[e.code];
  }
  if (e.key === 'Shift') return KEYSYM.Shift_L;
  if (e.key === 'Control') return KEYSYM.Control_L;
  if (e.key === 'Alt') return KEYSYM.Alt_L;
  if (e.key === 'Meta' || e.key === 'OS') return KEYSYM.Super_L;

  if (KEY_TO_SPECIAL[e.key]) {
    return KEY_TO_SPECIAL[e.key];
  }

  // Single printable ASCII / Latin-1 / Unicode character
  if (e.key && e.key.length === 1) {
    const cp = e.key.codePointAt(0) || 0;
    if (cp >= 0x20 && cp <= 0xff) {
      return cp;
    }
    if (cp > 0xff) {
      return 0x01000000 + cp;
    }
  }

  // Fallback by physical key code when Ctrl/Alt suppresses e.key printable value
  if (e.code.startsWith('Key') && e.code.length === 4) {
    const ch = e.code.slice(3);
    return (e.shiftKey ? ch.toUpperCase() : ch.toLowerCase()).charCodeAt(0);
  }
  if (e.code.startsWith('Digit') && e.code.length === 6) {
    return e.code.slice(5).charCodeAt(0);
  }
  if (e.code.startsWith('Numpad') && e.code.length === 7) {
    const d = e.code.slice(6);
    if (d >= '0' && d <= '9') {
      return d.charCodeAt(0);
    }
  }

  return null;
}
