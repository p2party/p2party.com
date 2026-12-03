import ctypes
import os
import subprocess
import time

assert os.environ.get("NETLAB_SYNTHETIC_MEDIA") == "1"
assert (
    subprocess.check_output(["ip", "netns", "identify"], text=True).strip()
    == os.environ["NETLAB_ID"] + "-b"
)
x = ctypes.CDLL("libX11.so.6")
t = ctypes.CDLL("libXtst.so.6")
x.XOpenDisplay.argtypes = [ctypes.c_char_p]
x.XOpenDisplay.restype = ctypes.c_void_p
x.XStringToKeysym.argtypes = [ctypes.c_char_p]
x.XStringToKeysym.restype = ctypes.c_ulong
x.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
x.XKeysymToKeycode.restype = ctypes.c_uint
x.XFlush.argtypes = [ctypes.c_void_p]
t.XTestFakeKeyEvent.argtypes = [
    ctypes.c_void_p,
    ctypes.c_uint,
    ctypes.c_int,
    ctypes.c_ulong,
]
d = x.XOpenDisplay(None)
if not d:
    raise SystemExit("No isolated virtual display")
keys = ["Alt_L", "a"]
codes = [x.XKeysymToKeycode(d, x.XStringToKeysym(k.encode())) for k in keys]
assert all(codes)
for state, sequence in [(1, codes), (0, reversed(codes))]:
    for code in sequence:
        t.XTestFakeKeyEvent(d, code, state, 0)
        x.XFlush(d)
        time.sleep(0.03)
