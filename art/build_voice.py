"""Match announcer. ElevenLabs takes (voice "Brad - Deep Cinematic Narrator", eleven_v4) in art/voice/*.mp3 are cut into lines
and given an even level and a short hall. Needs numpy and ffmpeg. Run: python art/build_voice.py"""
import json, os, subprocess, sys, tempfile, wave
import numpy as np
here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, '..', 'assets', 'voice'); os.makedirs(out, exist_ok=True)
# Lines in the order spoken in each script, and where each one starts and ends in each take (seconds)
SCRIPTS = {
  '2': ['ready', 'tdm', 'dom', 'lead', 'behind', 'winning', 'losing', 'minute', 'thirty', 'win'],
  '3': ['loss', 'draw', 'got_a', 'got_b', 'got_c', 'lost_a', 'lost_b', 'lost_c', 'all', 'none'],
  '4': ['scan', 'vest', 'strike', 'use_scan', 'use_vest', 'use_strike', 'double', 'triple', 'multi'],
}
STARTS = {
  '2a': [.24, 2.32, 5.68, 9.36, 11.36, 13.44, 16.24, 19.6, 21.36, 23.52], '2b': [.24, 2.32, 5.76, 9.44, 11.52, 13.44, 16.24, 19.6, 21.406, 23.2],
  '3a': [.24, 4.16, 6.8, 9.04, 11.36, 13.6, 15.76, 17.92, 20.24, 22.88], '3b': [.24, 4.16, 6.96, 9.28, 11.68, 14.08, 16.4, 18.72, 21.2, 23.84],
  '4a': [.32, 2.8, 4.8, 6.88, 9.04, 10.96, 13.28, 15.013, 16.747], '4b': [.32, 2.8, 5.28, 7.68, 10.32, 12.72, 15.28, 17.12, 19.303],
}
ENDS = {
  '2a': [1.12, 4.84, 8.6, 10.52, 12.44, 15.48, 19.12, 20.96, 22.68, 26.24], '2b': [1.6, 5.24, 9.04, 11, 13, 15.84, 19.12, 20.88, 22.8, 25.92],
  '3a': [2.8, 5.72, 8.48, 10.547, 13.08, 15.24, 17.08, 19.72, 22.36, 25.2], '3b': [2.76, 5.84, 8.4, 10.8, 13.36, 15.427, 17.64, 20.173, 22.84, 26.08],
  '4a': [1.2, 3.68, 5.8, 7.96, 9.96, 12.18, 13.96, 15.72, 19.2], '4b': [1.92, 3.84, 6.28, 8.827, 11.24, 13.88, 16.56, 18.48, 21.84],
}
TAKE = {k: '2b' for k in ['winning']} | {k: '3b' for k in ['all']} | {k: '4b' for k in ['vest', 'strike', 'double', 'triple']}  # lines where take 'a' is not the clearest one
SR, OUT = 44100, 24000
def band(x, points, sr):  # smooth EQ curve in dB, drawn over log frequency
    f = np.fft.rfftfreq(len(x), 1 / sr); fr, db = zip(*points)
    return np.fft.irfft(np.fft.rfft(x) * 10 ** (np.interp(np.log10(np.maximum(f, 1)), np.log10(fr), db) / 20), len(x))
def master(x):  # the voice is already a bass, so only a little warmth, a short hall and an even level. Heavier processing made words hard to understand
    x = x / (np.abs(x).max() + 1e-9); v = np.sqrt(np.convolve(x ** 2, np.ones(882) / 882, 'same')); a = np.where(v > .03 * v.max())[0]; x = np.pad(x[max(0, a[0] - 2600):a[-1] + 3500], (300, int(SR * .4)))
    x = band(x, [(20, -30), (50, -3), (90, 2), (180, 1), (400, 0), (11000, 0), (20000, -6)], SR)
    r = np.random.default_rng(4); t = np.arange(int(SR * .4)) / SR; ir = r.standard_normal(len(t)) * np.exp(-t * 13); ir[:int(.014 * SR)] = 0; ir = band(ir, [(20, -40), (200, 0), (3000, -3), (9000, -20), (20000, -40)], SR); ir /= np.sqrt((ir ** 2).sum())
    n = len(x) + len(ir); x = x + np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(ir, n), n)[:len(x)] * .03
    x[-2000:] *= np.linspace(1, 0, 2000); x = band(x, [(20, 0), (10500, 0), (12000, -60), (22000, -90)], SR); x = np.interp(np.arange(0, len(x) - 1, SR / OUT), np.arange(len(x)), x)
    v = np.sqrt(np.convolve(x ** 2, np.ones(1200) / 1200, 'same')); x = x * .24 / np.sqrt((x[v > .15 * v.max()] ** 2).mean())   # same loudness for every line
    return np.where(np.abs(x) > .7, np.sign(x) * (.7 + .25 * np.tanh((np.abs(x) - .7) / .25)), x)                               # round off the few loudest peaks
def raw(take, line):  # one line out of a take
    x = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(here, 'voice', take + '.mp3'), '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'], capture_output=True, check=True).stdout, np.int16).astype(float)
    i = SCRIPTS[take[0]].index(line); return x[max(0, int((STARTS[take][i] - .08) * SR)):int((ENDS[take][i] + .2) * SR)]
if __name__ == '__main__':
    parts, index, at = [], {}, 0
    for n, lines in SCRIPTS.items():
        for k in lines:
            y = (master(raw(TAKE.get(k, n + 'a'), k)) * 32767).astype(np.int16); index[k] = [round(at / OUT, 4), round(len(y) / OUT, 4)]; y = np.concatenate([y, np.zeros(OUT // 10, np.int16)]); parts.append(y); at += len(y)
    # One file for all lines, plus where each line starts and how long it is. The game loads the mp3: an eighth of the size.
    tmp = os.path.join(tempfile.gettempdir(), 'announcer.wav')
    with wave.open(tmp, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(OUT); w.writeframes(np.concatenate(parts).tobytes())
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libmp3lame', '-b:a', '48k', '-ac', '1', os.path.join(out, 'announcer.mp3')], check=True)
    json.dump(index, open(os.path.join(out, 'announcer.json'), 'w')); print(len(index), 'lines', at * 2 // 1024, 'KB')
