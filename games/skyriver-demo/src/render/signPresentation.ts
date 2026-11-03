export const SIGN_HOLOGRAM_DRIFT_M = 3.5;
export const SIGN_HOLOGRAM_RATE = 0.2;
export const SIGN_HOLOGRAM_PHASE_SCALE = 6.2831853;

export function signDisplayHeight(width: number, height: number, species: number): number {
  if (species > 4.5) return Math.min(height, width * 0.25);
  if (species > 2.5 && species < 3.5) return Math.min(height, width);
  if (species > 3.5 && species < 4.5) return Math.min(height, width * 1.6);
  return height;
}

export function signHologramDrift(mediaCode: number, phase: number, timeS: number): number {
  return mediaCode > 19.5
    ? Math.sin(timeS * SIGN_HOLOGRAM_RATE + phase * SIGN_HOLOGRAM_PHASE_SCALE) * SIGN_HOLOGRAM_DRIFT_M : 0;
}

export function signPresentationCentreY(y: number, width: number, height: number,
  species: number, mediaCode: number, phase: number, timeS: number): number {
  return y + (signDisplayHeight(width, height, species) - height) * 0.5
    + signHologramDrift(mediaCode, phase, timeS);
}

export const SIGN_PRESENTATION_GLSL = /* glsl */ `
float signDisplayHeight( vec2 size, float species ) {
  if ( species > 4.5 ) return min( size.y, size.x * 0.25 );
  if ( species > 2.5 && species < 3.5 ) return min( size.y, size.x );
  if ( species > 3.5 && species < 4.5 ) return min( size.y, size.x * 1.6 );
  return size.y;
}
float signHologramDrift( float mediaCode, float phase, float timeS ) {
  return mediaCode > 19.5 ? sin( timeS * ${SIGN_HOLOGRAM_RATE} + phase * ${SIGN_HOLOGRAM_PHASE_SCALE} ) * ${SIGN_HOLOGRAM_DRIFT_M} : 0.0;
}
`;
