import { expect, it } from 'vitest';
import { addPhysicsBodies, bodyMass, cookCenteredCollider, makePhysicsBody, makeWorld, physicsBodyById, removePhysicsBody, shellBody } from './physics';
import { INITIAL_DROP, dropSpawns, pressDrop, stepDrop } from './dropTest';
import { DROP_SOLIDS } from './dropTestSite';

it('drops matching balls and measures the larger rebound on rubber', () => {
  const physics = { world: makeWorld(), bodyIds: new Map() };
  const spawns = dropSpawns();
  try {
    const bodies = spawns.map(({ body }) => body);
    expect(bodies[0]!.voxels).not.toEqual(bodies[1]!.voxels);
    expect(bodies[0]!.material).toBe(bodies[1]!.material);
    expect(bodyMass(bodies[0]!)).toBe(bodyMass(bodies[1]!));
    expect(cookCenteredCollider(bodies[0]!.voxels, bodies[0]!.dims))
      .toEqual(cookCenteredCollider(bodies[1]!.voxels, bodies[1]!.dims));
    addPhysicsBodies(physics, [
      ...DROP_SOLIDS.map(shellBody),
      ...spawns.map(({ body, position, rotation }) => makePhysicsBody(body, { position, rotation, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] })),
    ]);
    let drop = pressDrop(physics, bodies, INITIAL_DROP, 1);
    expect(drop.state.kind).toBe('measuring');
    const [steel, rubber] = spawns.map(({ body }) => physicsBodyById(physics, body.id)!);
    expect(steel!.y).toBeCloseTo(rubber!.y);
    expect(steel!.y).toBeGreaterThan(spawns[0]!.position[1] + 2);
    for (let frame = 1; frame <= 150; frame++) {
      physics.world.step();
      drop = { ...drop, state: stepDrop(physics, drop.bodies, drop.state, frame) };
      if (drop.state.kind === 'result') break;
    }
    expect(drop.state.kind).toBe('result');
    if (drop.state.kind !== 'result') throw new Error('The drop did not finish');
    expect(drop.state.peaks[0]).not.toBeNull();
    expect(drop.state.peaks[1]).toBeGreaterThan(drop.state.peaks[0]! + 0.4);

    removePhysicsBody(physics, spawns[0]!.body.id);
    const inputs = drop.bodies.filter((body) => body.id !== spawns[0]!.body.id);
    const reset = pressDrop(physics, inputs, drop.state, 151);
    expect(reset.state.kind).toBe('measuring');
    expect(reset.bodies.map((body) => body.id)).toEqual(spawns.map(({ body }) => body.id));
    expect(physicsBodyById(physics, spawns[0]!.body.id)?.y).toBeCloseTo(steel!.y);
  } finally { physics.world.dispose(); }
});
