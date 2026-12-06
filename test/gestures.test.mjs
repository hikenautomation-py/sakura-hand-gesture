import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { G, T, classify, GestureStabilizer, heartCoreMargin } from '../src/gestures.js';
import { makeHand, straight, curled, heartCurls } from './helpers.mjs';

test('open palm reads as orbit', () => {
  const res = classify(makeHand({ curls: straight }), 1);
  assert.equal(res.id, G.ORBIT);
});

test('open palm at 16:9 gives the same gesture', () => {
  const lm = makeHand({ curls: straight, aspect: 16 / 9 });
  assert.equal(classify(lm, 16 / 9).id, G.ORBIT);
});

test('fist reads as core', () => {
  const res = classify(makeHand({ curls: curled }), 1);
  assert.equal(res.id, G.CORE);
});

test('pointing index reads as beam', () => {
  const res = classify(makeHand({ curls: [1, 0, 1, 1, 1] }), 1);
  assert.equal(res.id, G.BEAM);
});

test('finger heart (index away from palm, others curled) reads as heart', () => {
  const res = classify(makeHand({ curls: heartCurls, thumbPinch: 0.03 }), 1);
  assert.equal(res.id, G.HEART);
  assert.ok(res.metrics.pinch < T.pinch);
  assert.ok(res.metrics.indexReach > T.indexReach);
});

test('heart is recognised at 16:9 too', () => {
  const res = classify(makeHand({ curls: heartCurls, thumbPinch: 0.03, aspect: 16 / 9 }), 16 / 9);
  assert.equal(res.id, G.HEART);
});

test('closed fist with the thumb tip resting on the index reads as core, not heart', () => {
  // Regression: a real fist often ends with the thumb tip touching the index
  // tip. That shrinks `pinch` to heart levels and used to hijack the gesture.
  const res = classify(makeHand({ curls: curled, thumbPinch: 0.03 }), 1);
  assert.equal(res.id, G.CORE);
  assert.ok(res.metrics.pinch < T.pinch, 'pinch alone still looks like a heart');
  assert.ok(res.metrics.indexReach < T.indexReach);
});

test('OK sign (pinch with three fingers open) reads as ring', () => {
  const res = classify(makeHand({ curls: [0, 0, 0, 0, 0], thumbPinch: 0.04 }), 1);
  assert.equal(res.id, G.RING);
});

test('index + middle together reads as comet', () => {
  const res = classify(makeHand({ curls: [1, 0, 0, 1, 1] }), 1);
  assert.equal(res.id, G.COMET);
  assert.ok(res.metrics.twoFingerGap < T.twoFingerGap);
});

test('index + middle spread apart reads as vortex', () => {
  const res = classify(makeHand({ curls: [1, 0, 0, 1, 1], angles: [0, -0.55, 0.55, 0, 0] }), 1);
  assert.equal(res.id, G.VORTEX);
  assert.ok(res.metrics.twoFingerGap > T.twoFingerGap);
});

test('unrecognised pose falls back to idle', () => {
  const res = classify(makeHand({ curls: [1, 1, 0, 1, 0] }), 1);
  assert.equal(res.id, G.IDLE);
});

test('a plain fist and a finger heart both stay clear of the ambiguous band', () => {
  const fist = classify(makeHand({ curls: curled, thumbPinch: 0.03 }), 1);
  const heart = classify(makeHand({ curls: heartCurls, thumbPinch: 0.03 }), 1);
  assert.equal(heartCoreMargin(fist.metrics), 0);
  assert.equal(heartCoreMargin(heart.metrics), 0);
});

test('a closed hand parked on the indexReach threshold raises the hint', () => {
  const ext = [true, false, false, false, false];
  const onLine = heartCoreMargin({ pinch: 0.2, indexReach: T.indexReach, ext });
  assert.ok(onLine > 0.5, `expected a strong hint on the line, got ${onLine}`);

  const nearLine = heartCoreMargin({ pinch: 0.2, indexReach: T.indexReach * 1.04, ext });
  assert.ok(nearLine > 0 && nearLine < onLine, 'the hint fades before the threshold edge');

  // Thumb parked far away: a fist that can never be read as a pinch.
  assert.equal(heartCoreMargin({ pinch: 0.95, indexReach: T.indexReach, ext }), 0);
});

test('an open hand is never ambiguous, whatever the thumb does', () => {
  const ext = [true, true, true, true, true];
  assert.equal(heartCoreMargin({ pinch: 0.05, indexReach: T.indexReach, ext }), 0);
  assert.equal(heartCoreMargin({ pinch: 0.05, indexReach: T.indexReach }), 0);
});

test('stabilizer refuses a quick flip between core and heart', () => {
  const s = new GestureStabilizer();
  s.force(G.CORE, 0);
  let out = G.CORE;
  for (let i = 1; i <= 12; i++) out = s.update(G.HEART, i * 16); // ~190 ms of heart
  assert.equal(out, G.CORE, 'the confusable pair needs more evidence than that');
  for (let i = 13; i <= 40; i++) out = s.update(G.HEART, i * 16);
  assert.equal(out, G.HEART, 'a pose that is actually held still wins');
});

test('stabilizer switches away from a fist quickly for an unrelated gesture', () => {
  const s = new GestureStabilizer();
  s.force(G.CORE, 0);
  let out = G.CORE;
  for (let i = 1; i <= 16; i++) out = s.update(G.ORBIT, i * 16); // ~256 ms
  assert.equal(out, G.ORBIT);
});

test('stabilizer decays to idle when the hand disappears', () => {
  const s = new GestureStabilizer();
  s.force(G.CORE, 0);
  assert.equal(s.decay(0, 900), G.CORE);
  assert.equal(s.decay(1000, 900), G.IDLE);
});

// Landmarks captured with MediaPipe from real photos of the hand this project
// is tuned for (tools/landmark-probe.html -> test/fixtures). Synthetic poses
// pinch to 0.03; a real finger heart sits at 0.30-0.46 because z is noisy.
const realHands = JSON.parse(
  readFileSync(new URL('./fixtures/real-hand-landmarks.json', import.meta.url), 'utf8'),
);

for (const sample of realHands) {
  test(`real photo: ${sample.name} reads as ${sample.expect}`, () => {
    const aspect = sample.width / sample.height;
    const res = classify(sample.landmarks, aspect);
    assert.equal(res.id, G[sample.expect.toUpperCase()]);
  });
}

test('a real finger heart crosses the tips and scores above a shrug', () => {
  const hearts = realHands.filter((s) => s.expect === 'heart');
  let loose = 0;
  for (const sample of hearts) {
    const res = classify(sample.landmarks, sample.width / sample.height);
    if (res.metrics.pinch > T.pinch) loose++;
    assert.ok(res.metrics.pinch < T.deepPinch, `${sample.name} pinch ${res.metrics.pinch}`);
    assert.ok(res.metrics.crossOver > 0, `${sample.name} crosses the tips`);
    assert.ok(res.score > 0.3, `${sample.name} scores ${res.score}`);
  }
  assert.ok(loose > 0, 'at least one real heart is looser than the tight-pinch threshold');
});

test('a thumbs-up does not cross the tips, so a loose pinch is not enough', () => {
  const thumbs = realHands.find((s) => s.expect === 'core');
  const res = classify(thumbs.landmarks, thumbs.width / thumbs.height);
  assert.ok(res.metrics.pinch < T.deepPinch, 'it is close enough to fool a bare pinch test');
  assert.ok(res.metrics.crossOver < 0, 'but the index stops behind the thumb tip');
  assert.ok(res.metrics.indexPalmAngle > T.indexAlongPalm, 'and sticks out sideways');
});

test('a folded index misread as straight is not a beam', () => {
  const thumbs = realHands.find((s) => s.expect === 'core');
  const res = classify(thumbs.landmarks, thumbs.width / thumbs.height);
  assert.equal(res.metrics.ext[1], true, 'the raw straightness test is fooled');
  assert.notEqual(res.id, G.BEAM, 'the palm-axis check saves it');
});
