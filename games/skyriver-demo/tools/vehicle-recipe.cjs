'use strict';
const fs = require('node:fs');

module.exports = function readVehicleRecipe(filename, kit) {
  const value = JSON.parse(fs.readFileSync(filename, 'utf8'));
  const fail = message => { throw new Error('VEHICLE_RECIPE: ' + message); };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('Expected a JSON object.');
  const allowed = new Set(['id', 'name', 'template', 'clearanceBounds', 'taxiSign', 'scale']);
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail('Unknown field: ' + key);
  for (const key of ['id', 'name']) if (typeof value[key] !== 'string' || value[key].trim() === '') fail(key + ' must be a non-empty string.');
  if (kit.VEHICLE_IDS.includes(value.id)) fail('Use a new recipe ID. Built-in IDs belong to the game catalog.');
  if (typeof value.template !== 'string' || !Object.hasOwn(kit.VEHICLE_TEMPLATES, value.template)) fail('Unknown template: ' + String(value.template));
  const bounds = value.clearanceBounds;
  if (bounds === null || typeof bounds !== 'object' || Array.isArray(bounds)) fail('clearanceBounds needs min and max points.');
  for (const key of Object.keys(bounds)) if (!['min', 'max'].includes(key)) fail('Unknown clearanceBounds field: ' + key);
  for (const key of ['min', 'max']) if (!Array.isArray(bounds[key]) || bounds[key].length !== 3 || !bounds[key].every(Number.isFinite)) fail('clearanceBounds.' + key + ' needs three finite numbers.');
  for (let axis = 0; axis < 3; axis++) if (!(bounds.max[axis] > bounds.min[axis])) fail('Each clearance extent must be positive.');
  if (Math.abs(bounds.min[0] + bounds.max[0]) > 0.00001) fail('The clearance box must be symmetric across local X.');
  if (value.taxiSign !== undefined && typeof value.taxiSign !== 'boolean') fail('taxiSign must be true or false.');
  if (value.scale !== undefined && (!Number.isFinite(value.scale) || value.scale <= 0)) fail('scale must be positive and finite.');
  return { input: value, definition: kit.defineVehicleRecipe(value) };
};
