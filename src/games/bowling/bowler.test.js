import { describe, expect, it } from 'vitest';
import { BODY, length, sub } from '../baseball/body.js';
import { HAND_OFFSET, SLIDE_Z, STANCE_ARM, STANCE_Z, bowlerPose, standingPose } from './bowler.js';

const distance = (a, b) => length(sub(a, b));

describe('bowlerPose', () => {
  it('stands behind the foul line to line up, cradling the ball', () => {
    const pose = bowlerPose({ x: 0, walk: 0, armDeg: STANCE_ARM, holding: false });
    expect(pose.lHip[2]).toBeCloseTo(STANCE_Z, 1);
    expect(distance(pose.lHand, pose.rHand)).toBeLessThan(0.2);
  });

  it('ends the approach in a slide near the foul line', () => {
    const pose = bowlerPose({ x: 0, walk: 1, armDeg: 0, holding: true });
    expect(pose.lHip[2]).toBeCloseTo(SLIDE_Z, 1);
    // The sliding (left) foot is out in front of the trailing right foot.
    expect(pose.lAnkle[2]).toBeGreaterThan(pose.rAnkle[2] + 0.4);
    expect(pose.lAnkle[2]).toBeLessThan(0);
  });

  it('swings the ball past the hip, on the line the ball will roll', () => {
    for (const x of [-0.3, 0, 0.25]) {
      const pose = bowlerPose({ x, walk: 1, armDeg: 0, holding: true });
      expect(pose.rHand[0]).toBeCloseTo(x, 1);
    }
    expect(HAND_OFFSET).toBeGreaterThan(BODY.hipWidth / 2);
  });

  it('follows the arm angle: down, behind, and out in front', () => {
    const at = (armDeg) => bowlerPose({ x: 0, walk: 1, armDeg, holding: true });
    const shoulder = at(0).rSh;
    expect(at(0).rHand[1]).toBeLessThan(shoulder[1] - 0.3);
    expect(at(-60).rHand[2]).toBeLessThan(shoulder[2] - 0.2);
    expect(at(90).rHand[2]).toBeGreaterThan(shoulder[2] + 0.3);
  });

  it('keeps every bone its proper length', () => {
    for (const walk of [0, 0.3, 0.6, 1]) {
      for (const armDeg of [-60, 0, 120]) {
        const pose = bowlerPose({ x: 0, walk, armDeg, holding: true });
        for (const side of ['l', 'r']) {
          expect(distance(pose[`${side}Sh`], pose[`${side}El`])).toBeCloseTo(BODY.upperArm, 2);
          expect(distance(pose[`${side}Hip`], pose[`${side}Knee`])).toBeCloseTo(BODY.thigh, 2);
        }
      }
    }
  });

  it('bowls left-handed as a mirror image: the ball on the left of the body', () => {
    for (const x of [-0.3, 0, 0.25]) {
      const right = bowlerPose({ x, walk: 1, armDeg: 0, holding: true });
      const left = bowlerPose({ x, walk: 1, armDeg: 0, holding: true, hand: 'left' });
      // Either way the ball is on its line…
      expect(left.rHand[0]).toBeCloseTo(x, 1);
      // …but the body is on the other side of it.
      const middle = (pose) => (pose.lHip[0] + pose.rHip[0]) / 2;
      expect(middle(right)).toBeLessThan(x);
      expect(middle(left)).toBeGreaterThan(x);
      // A left-hander slides on the right foot.
      expect(left.lAnkle[2]).toBeCloseTo(right.lAnkle[2], 6);
      expect(left.head[1]).toBeCloseTo(right.head[1], 6);
    }
  });
});

describe('standingPose', () => {
  it('stands centred where it is put, on the floor', () => {
    for (const hand of /** @type {const} */ (['right', 'left'])) {
      const pose = standingPose({ x: 0.8, z: -1, hand });
      expect((pose.lHip[0] + pose.rHip[0]) / 2).toBeCloseTo(0.8, 6);
      expect(pose.lHip[2]).toBeCloseTo(-1, 1);
      expect(Math.min(pose.lHeel[1], pose.rHeel[1])).toBeLessThan(0.1);
    }
  });

  it('cheers with the ball up over its head, and hops', () => {
    const still = standingPose({ x: 0, z: 0 });
    const cheering = standingPose({ x: 0, z: 0, cheer: 1, hop: 0.1 });
    expect(cheering.rHand[1]).toBeGreaterThan(cheering.head[1]);
    expect(cheering.lAnkle[1]).toBeCloseTo(still.lAnkle[1] + 0.1, 6);
  });
});
