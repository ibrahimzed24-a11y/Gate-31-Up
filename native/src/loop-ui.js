'use strict';
// Loop UI controller for the shell. Plain JS, no DOM needed for the logic (bindLoopUI adds the DOM part).
// It owns the loop state of ONE deck and talks to it only through G31Deck.setLoop / loopOff / reloop.
// Needs from the shell: loops (the G31 loops bundle), deck, getPlayheadSample() (source samples, integer or float), getBeatMap() (loops.BeatMap or null), durationSamples, sampleRate.
//
// Buttons -> action (data-loop attribute value):
//   "in"          set loop-in at the playhead (snapped to a beat when snap is on and a beat map exists)
//   "out"         set loop-out at the playhead; starts the loop if in < out
//   "beat:<n>"    n in 0.03125, 0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32: beat loop from the playhead, needs a beat map
//   "half" "double"  halve / double the active loop
//   "move:-1" "move:1"  move by one loop length
//   "exit"        leave the loop (with slip: the track resumes where it would have been)
//   "reloop"      jump to the last loop start and loop again
//   "slip"        toggle slip mode, "snap" toggle snap-to-beat
// Deck messages sent: {type:'loop',start,end,xfade,shape,slip} | {type:'loopoff'} | {type:'reloop'} (through the Deck wrapper).
function createLoopController(opts) {
  const { loops, deck, getPlayheadSample, getBeatMap, durationSamples, sampleRate, onState } = opts;
  const st = { loop: null, active: false, slip: false, snap: true, loopIn: null, error: '', xfade: opts.xfade === undefined ? 64 : opts.xfade, shape: opts.shape || 'linear', seq: 0 };
  const emit = () => { if (onState) onState(Object.assign({}, st, { loop: st.loop && Object.assign({}, st.loop) })); };
  const fail = (msg) => { st.error = msg; emit(); return false; };
  function apply(loop) {
    st.loop = loop; st.active = true; st.error = '';
    deck.setLoop(loop, { xfade: st.xfade, shape: st.shape, slip: st.slip }); emit(); return true;
  }
  const map = () => getBeatMap && getBeatMap();
  const A = {
    in() { let p = Math.round(getPlayheadSample()); const m = map(); if (st.snap && m) p = m.nearestBeatSample(p); st.loopIn = p; st.error = ''; emit(); return true; },
    out() {
      if (st.loopIn === null) return fail('Set loop-in first.');
      let p = Math.round(getPlayheadSample()); const m = map(); if (st.snap && m) p = m.nearestBeatSample(p);
      try { return apply(loops.makeManualLoop('loop' + (++st.seq), st.loopIn, p, sampleRate, { durationSamples })); } catch (e) { return fail(e.message); }
    },
    beat(n) {
      const m = map(); if (!m) return fail('No beat grid for this track yet, so a beat loop is not possible.');
      try { return apply(loops.makeBeatLoop('loop' + (++st.seq), m, Math.round(getPlayheadSample()), n, { snap: st.snap, durationSamples })); } catch (e) { return fail(e.message); }
    },
    half() { if (!st.loop) return fail('No loop.'); try { return apply(loops.halveLoop(st.loop, map() || undefined)); } catch (e) { return fail(e.message); } },
    double() { if (!st.loop) return fail('No loop.'); try { return apply(loops.doubleLoop(st.loop, map() || undefined, durationSamples)); } catch (e) { return fail(e.message); } },
    move(dir) { if (!st.loop) return fail('No loop.'); try { return apply(loops.moveLoop(st.loop, dir, map() || undefined, durationSamples)); } catch (e) { return fail(e.message); } },
    exit() { if (!st.active) return false; deck.loopOff(); st.active = false; st.error = ''; emit(); return true; },
    reloop() { if (!st.loop) return fail('No loop to return to.'); deck.reloop(); st.active = true; st.error = ''; emit(); return true; },
    slip() { st.slip = !st.slip; if (st.active && st.loop) apply(st.loop); else emit(); return st.slip; },
    snap() { st.snap = !st.snap; emit(); return st.snap; },
  };
  function run(action) {
    const [name, arg] = String(action).split(':');
    if (name === 'beat') { const n = Number(arg); if (!loops.BEAT_LOOP_LENGTHS.includes(n)) return fail('Unknown beat loop length ' + arg); return A.beat(n); }
    if (name === 'move') { const d = Number(arg); if (d !== 1 && d !== -1) return fail('move needs :1 or :-1'); return A.move(d); }
    if (typeof A[name] !== 'function' || name === 'beat' || name === 'move') return fail('Unknown loop action ' + action);
    return A[name]();
  }
  return { run, state: () => Object.assign({}, st), BUTTONS: ['in', 'out', 'beat:0.25', 'beat:0.5', 'beat:1', 'beat:2', 'beat:4', 'beat:8', 'beat:16', 'beat:32', 'half', 'double', 'move:-1', 'move:1', 'exit', 'reloop', 'slip', 'snap'] };
}
// DOM glue: any element with data-loop="<action>" inside root runs that action on click. Marks the active beat button with .on
function bindLoopUI(root, ctl, onState) {
  root.querySelectorAll('[data-loop]').forEach((el) => el.addEventListener('click', () => ctl.run(el.getAttribute('data-loop'))));
  return (s) => { root.querySelectorAll('[data-loop^="beat:"]').forEach((el) => el.classList.toggle('on', !!(s.active && s.loop && s.loop.beats === Number(el.getAttribute('data-loop').slice(5))))); if (onState) onState(s); };
}
if (typeof module !== 'undefined') module.exports = { createLoopController, bindLoopUI }; else (typeof window !== 'undefined' ? window : globalThis).G31LoopUI = { createLoopController, bindLoopUI };
