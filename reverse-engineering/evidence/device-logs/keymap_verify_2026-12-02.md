# Live keymap verification - 2026-12-02

Read-only. No Set*/write command was sent.

Host: Windows, dongle `3554:FA09` "2.4G Wireless Receiver" (CX), collection `0xFF02/2`,
`GetMatrix` wireless cmd `0x41`, layer in byte-4 high nibble. Tool:
`tools/hid-probes/verify_keymap.py`.

## Result

- Layer 0: 504 B, 85 non-empty positions.
- **Keymap position == `ledIndex`** for all 82 keys in `led-map.json`: 81 return
  the expected HID usage / modifier bit, `FN` (59) returns vendor `0D:000000`.
- `protocolPos` is a *byte* offset: `protocolPos == 8 + 4 * ledIndex` (header + 4-byte
  records), so indexing the 126-record layer by `protocolPos` is wrong.
- Programmed positions with no `led-map` entry (expected):
  - 75 -> `0x32` Non-US `#` (ISO key, not populated on ANSI)
  - 76 -> `0x64` Non-US `\` (ISO key, not populated on ANSI)
  - 90 -> consumer `0xE2` Mute = knob press (no LED)
- Layer 1 (Fn) is the factory media/system layer, see table below.
- Not yet verified on hardware: that the custom-light planar frame uses the same
  index (needs a one-key-at-a-time LED walk).

## Decoded non-empty positions (`page:value`, big-endian 32-bit records)

### Layer 0

| pos | led-map key | kind | code |
|---:|---|---|---|
| 0 | ESC | keyboard | `00:000029` |
| 1 | GRAVE | keyboard | `00:000035` |
| 2 | TAB | keyboard | `00:00002b` |
| 3 | CAPSLOCK | keyboard | `00:000039` |
| 4 | LSHIFT | modifier | `00:020000` |
| 5 | LCTRL | modifier | `00:010000` |
| 7 | 1 | keyboard | `00:00001e` |
| 8 | Q | keyboard | `00:000014` |
| 9 | A | keyboard | `00:000004` |
| 10 | Z | keyboard | `00:00001d` |
| 11 | LGUI | modifier | `00:080000` |
| 12 | F1 | keyboard | `00:00003a` |
| 13 | 2 | keyboard | `00:00001f` |
| 14 | W | keyboard | `00:00001a` |
| 15 | S | keyboard | `00:000016` |
| 16 | X | keyboard | `00:00001b` |
| 17 | LALT | modifier | `00:040000` |
| 18 | F2 | keyboard | `00:00003b` |
| 19 | 3 | keyboard | `00:000020` |
| 20 | E | keyboard | `00:000008` |
| 21 | D | keyboard | `00:000007` |
| 22 | C | keyboard | `00:000006` |
| 24 | F3 | keyboard | `00:00003c` |
| 25 | 4 | keyboard | `00:000021` |
| 26 | R | keyboard | `00:000015` |
| 27 | F | keyboard | `00:000009` |
| 28 | V | keyboard | `00:000019` |
| 30 | F4 | keyboard | `00:00003d` |
| 31 | 5 | keyboard | `00:000022` |
| 32 | T | keyboard | `00:000017` |
| 33 | G | keyboard | `00:00000a` |
| 34 | B | keyboard | `00:000005` |
| 35 | SPACE | keyboard | `00:00002c` |
| 36 | F5 | keyboard | `00:00003e` |
| 37 | 6 | keyboard | `00:000023` |
| 38 | Y | keyboard | `00:00001c` |
| 39 | H | keyboard | `00:00000b` |
| 40 | N | keyboard | `00:000011` |
| 42 | F6 | keyboard | `00:00003f` |
| 43 | 7 | keyboard | `00:000024` |
| 44 | U | keyboard | `00:000018` |
| 45 | J | keyboard | `00:00000d` |
| 46 | M | keyboard | `00:000010` |
| 48 | F7 | keyboard | `00:000040` |
| 49 | 8 | keyboard | `00:000025` |
| 50 | I | keyboard | `00:00000c` |
| 51 | K | keyboard | `00:00000e` |
| 52 | COMMA | keyboard | `00:000036` |
| 53 | RALT | modifier | `00:400000` |
| 54 | F8 | keyboard | `00:000041` |
| 55 | 9 | keyboard | `00:000026` |
| 56 | O | keyboard | `00:000012` |
| 57 | L | keyboard | `00:00000f` |
| 58 | DOT | keyboard | `00:000037` |
| 59 | FN | vendor | `0d:000000` |
| 60 | F9 | keyboard | `00:000042` |
| 61 | 0 | keyboard | `00:000027` |
| 62 | P | keyboard | `00:000013` |
| 63 | SEMICOLON | keyboard | `00:000033` |
| 64 | SLASH | keyboard | `00:000038` |
| 65 | RCTRL | modifier | `00:100000` |
| 66 | F10 | keyboard | `00:000043` |
| 67 | MINUS | keyboard | `00:00002d` |
| 68 | LBRACKET | keyboard | `00:00002f` |
| 69 | QUOTE | keyboard | `00:000034` |
| 72 | F11 | keyboard | `00:000044` |
| 73 | EQUAL | keyboard | `00:00002e` |
| 74 | RBRACKET | keyboard | `00:000030` |
| 75 | - | keyboard | `00:000032` |
| 76 | - | keyboard | `00:000064` |
| 78 | F12 | keyboard | `00:000045` |
| 79 | BACKSPACE | keyboard | `00:00002a` |
| 80 | BACKSLASH | keyboard | `00:000031` |
| 81 | ENTER | keyboard | `00:000028` |
| 82 | RSHIFT | modifier | `00:200000` |
| 83 | LEFT | keyboard | `00:000050` |
| 84 | PRINTSCREEN | keyboard | `00:000046` |
| 88 | UP | keyboard | `00:000052` |
| 89 | DOWN | keyboard | `00:000051` |
| 90 | - | consumer | `02:0000e2` |
| 91 | DELETE | keyboard | `00:00004c` |
| 92 | PAGEUP | keyboard | `00:00004b` |
| 93 | PAGEDOWN | keyboard | `00:00004e` |
| 94 | END | keyboard | `00:00004d` |
| 95 | RIGHT | keyboard | `00:00004f` |

Raw layer 0 (504 B):

```
00000029 00000035 0000002b 00000039 00020000 00010000 00000000 0000001e 00000014 00000004 0000001d 00080000
0000003a 0000001f 0000001a 00000016 0000001b 00040000 0000003b 00000020 00000008 00000007 00000006 00000000
0000003c 00000021 00000015 00000009 00000019 00000000 0000003d 00000022 00000017 0000000a 00000005 0000002c
0000003e 00000023 0000001c 0000000b 00000011 00000000 0000003f 00000024 00000018 0000000d 00000010 00000000
00000040 00000025 0000000c 0000000e 00000036 00400000 00000041 00000026 00000012 0000000f 00000037 0d000000
00000042 00000027 00000013 00000033 00000038 00100000 00000043 0000002d 0000002f 00000034 00000000 00000000
00000044 0000002e 00000030 00000032 00000064 00000000 00000045 0000002a 00000031 00000028 00200000 00000050
00000046 00000000 00000000 00000000 00000052 00000051 020000e2 0000004c 0000004b 0000004e 0000004d 0000004f
00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000
00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000
00000000 00000000 00000000 00000000 00000000 00000000
```

### Layer 1

| pos | led-map key | kind | code |
|---:|---|---|---|
| 0 | ESC | vendor | `07:000004` |
| 1 | GRAVE | vendor | `08:070000` |
| 7 | 1 | vendor | `07:000005` |
| 8 | Q | vendor | `07:00000d` |
| 11 | LGUI | vendor | `07:000001` |
| 12 | F1 | consumer | `02:000194` |
| 13 | 2 | vendor | `07:000006` |
| 18 | F2 | consumer | `02:000223` |
| 19 | 3 | vendor | `07:000007` |
| 24 | F3 | consumer | `02:000192` |
| 25 | 4 | vendor | `07:000008` |
| 30 | F4 | consumer | `02:00018a` |
| 33 | G | vendor | `07:00000a` |
| 35 | SPACE | vendor | `07:000011` |
| 36 | F5 | consumer | `02:000183` |
| 42 | F6 | consumer | `02:0000b7` |
| 48 | F7 | consumer | `02:0000b6` |
| 54 | F8 | consumer | `02:0000cd` |
| 59 | FN | vendor | `0d:000000` |
| 60 | F9 | consumer | `02:0000b5` |
| 66 | F10 | consumer | `02:0000e2` |
| 67 | MINUS | vendor | `08:010000` |
| 72 | F11 | consumer | `02:0000ea` |
| 73 | EQUAL | vendor | `08:020000` |
| 78 | F12 | consumer | `02:0000e9` |
| 83 | LEFT | vendor | `08:040200` |
| 84 | PRINTSCREEN | vendor | `08:000000` |
| 88 | UP | vendor | `08:030100` |
| 89 | DOWN | vendor | `08:030200` |
| 91 | DELETE | keyboard | `00:000049` |
| 92 | PAGEUP | keyboard | `00:000047` |
| 93 | PAGEDOWN | keyboard | `00:000048` |
| 94 | END | keyboard | `00:00004a` |
| 95 | RIGHT | vendor | `08:040100` |

Raw layer 1 (504 B):

```
07000004 08070000 00000000 00000000 00000000 00000000 00000000 07000005 0700000d 00000000 00000000 07000001
02000194 07000006 00000000 00000000 00000000 00000000 02000223 07000007 00000000 00000000 00000000 00000000
02000192 07000008 00000000 00000000 00000000 00000000 0200018a 00000000 00000000 0700000a 00000000 07000011
02000183 00000000 00000000 00000000 00000000 00000000 020000b7 00000000 00000000 00000000 00000000 00000000
020000b6 00000000 00000000 00000000 00000000 00000000 020000cd 00000000 00000000 00000000 00000000 0d000000
020000b5 00000000 00000000 00000000 00000000 00000000 020000e2 08010000 00000000 00000000 00000000 00000000
020000ea 08020000 00000000 00000000 00000000 00000000 020000e9 00000000 00000000 00000000 00000000 08040200
08000000 00000000 00000000 00000000 08030100 08030200 00000000 00000049 00000047 00000048 0000004a 08040100
00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000
00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000
00000000 00000000 00000000 00000000 00000000 00000000
```
