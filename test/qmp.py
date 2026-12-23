# qmp.py SOCKET shot FILE | click|dclick|rclick X Y | type TEXT | key KEYS : drive a QEMU VM (used by desktop.sh).
import json, socket, sys, time
s = socket.socket(socket.AF_UNIX); s.connect(sys.argv[1]); f = s.makefile('rw')
def cmd(name, **args):
    f.write(json.dumps({'execute': name, 'arguments': args}) + '\n'); f.flush()
    while True:
        r = json.loads(f.readline())
        if 'error' in r: sys.exit('qmp: %s' % r['error'])
        if 'return' in r: return r['return']
f.readline(); cmd('qmp_capabilities')
def key(k): cmd('human-monitor-command', **{'command-line': 'sendkey ' + k}); time.sleep(0.08)
what, a = sys.argv[2], sys.argv[3:]
if what == 'shot':
    cmd('screendump', filename=a[0], format='png')
elif what in ('click', 'dclick', 'rclick'):
    x, y = int(a[0]) * 32767 // 1280, int(a[1]) * 32767 // 800
    move = [{'type': 'abs', 'data': {'axis': 'x', 'value': x}}, {'type': 'abs', 'data': {'axis': 'y', 'value': y}}]
    cmd('input-send-event', events=move); time.sleep(0.2)
    for _ in range(2 if what == 'dclick' else 1):
        for down in (True, False):
            cmd('input-send-event', events=[{'type': 'btn', 'data': {'down': down, 'button': 'right' if what == 'rclick' else 'left'}}]); time.sleep(0.08)
elif what == 'key':
    for k in a: key(k)
elif what == 'type':
    names = {' ': 'spc', '.': 'dot', '/': 'slash', '-': 'minus', '_': 'shift-minus', '=': 'equal', ':': 'shift-semicolon', ';': 'semicolon',
             ',': 'comma', '|': 'shift-backslash', '~': 'shift-grave_accent', '&': 'shift-7', '*': 'shift-8', "'": 'apostrophe', '"': 'shift-apostrophe'}
    for c in a[0]:
        key(names.get(c) or ('shift-' + c.lower() if c.isupper() else c))
