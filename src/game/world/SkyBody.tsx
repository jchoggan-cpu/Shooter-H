import { useEffect, useMemo } from 'react';
import { MathUtils, Matrix3, Matrix4, NormalBlending, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { effectTime, NOISE3, OUTPUT } from './effects/glsl';
import type { SkyBodyDef, Vec3 } from './mapTypes';

/** How far from the camera the body is drawn: past all scenery, nearer than the star sphere, inside the far plane. */
const DISTANCE = 400;
/** Quad size relative to the body's radius, leaving room for the atmosphere glow. */
const HALO: Record<SkyBodyDef['kind'], number> = { earth: 1.14, moon: 1.02, gasGiant: 1.06 };

/** The quad always faces the camera and stays DISTANCE away along the body's direction: the body sits at infinity. */
const VERTEX = /* glsl */ `
  uniform vec3 dir;
  uniform vec3 right;
  uniform vec3 up;
  uniform float radius;
  uniform float halo;
  varying vec2 vDisc;
  void main() {
    vDisc = position.xy * 2.0 * halo; // in body radii, 0 at the centre
    vec3 p = cameraPosition + dir * ${DISTANCE.toFixed(1)} + ( right * position.x + up * position.y ) * 2.0 * radius * halo;
    gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
  }`;

/**
 * Ray-traced sphere on the quad: each pixel inside the unit disc gets its surface normal, which is
 * turned into the planet's own frame (`spin`) to sample procedural terrain, and lit by the sun with
 * a soft terminator. Outside the disc only the atmosphere (Earth, gas giant) glows, on the sunlit side.
 */
const FRAGMENT = /* glsl */ `
  uniform vec3 dir;
  uniform vec3 right;
  uniform vec3 up;
  uniform vec3 sun;
  uniform mat3 spin;
  uniform float time;
  uniform float halo;
  varying vec2 vDisc;
  ${NOISE3}

  vec3 earth( vec3 P, vec3 N, float ndl ) {
    // Domain-warped fbm: values above sea level are land.
    vec3 q = P * 1.6 + 0.6 * vec3( fbm3( P * 1.3 + 4.0, 3 ), fbm3( P * 1.3 + 9.0, 3 ), fbm3( P * 1.3 + 1.0, 3 ) );
    float h = fbm3( q, 6 );
    float land = smoothstep( 0.525, 0.535, h );
    float lat = abs( P.y );
    float detail = fbm3( P * 9.0, 4 );
    // Deserts in the subtropics, forests elsewhere, rock where it is high.
    float dry = smoothstep( 0.15, 0.3, lat ) * smoothstep( 0.5, 0.35, lat ) * smoothstep( 0.4, 0.6, detail + 0.15 );
    vec3 ground = mix( vec3( 0.07, 0.17, 0.05 ), vec3( 0.16, 0.2, 0.08 ), detail );
    ground = mix( ground, vec3( 0.48, 0.38, 0.22 ), dry );
    ground = mix( ground, vec3( 0.32, 0.29, 0.25 ), smoothstep( 0.6, 0.7, h ) );
    vec3 ocean = mix( vec3( 0.005, 0.03, 0.12 ), vec3( 0.02, 0.16, 0.3 ), smoothstep( 0.46, 0.525, h ) );
    float ice = smoothstep( 0.8, 0.86, lat + ( detail - 0.5 ) * 0.15 );
    vec3 albedo = mix( ocean, ground, land );
    albedo = mix( albedo, vec3( 0.9, 0.93, 0.97 ), ice );
    // Clouds: their own warped fbm, drifting slowly.
    vec3 cp = P * 2.4 + vec3( time * 0.004, 0.0, 0.0 );
    float c = fbm3( cp + 1.2 * vec3( fbm3( cp * 0.8, 3 ), 0.0, fbm3( cp * 0.8 + 3.0, 3 ) ), 5 );
    float cloud = smoothstep( 0.5, 0.72, c );
    vec3 V = -dir;
    float lambert = max( ndl, 0.0 );
    float day = smoothstep( -0.08, 0.18, ndl );
    vec3 col = albedo * lambert * 1.6;
    // Sun glint on open water.
    vec3 H = normalize( sun + V );
    col += vec3( 1.0, 0.95, 0.85 ) * pow( max( dot( N, H ), 0.0 ), 70.0 ) * 1.4 * ( 1.0 - land ) * ( 1.0 - ice ) * ( 1.0 - cloud ) * day;
    col = mix( col, vec3( 1.0 ) * ( lambert * 1.5 + 0.01 ), cloud * 0.92 );
    // Blue atmosphere: a fresnel rim on the lit side, and a little haze over everything lit.
    float rim = pow( 1.0 - max( dot( N, V ), 0.0 ), 3.0 );
    vec3 sky = vec3( 0.25, 0.5, 1.0 );
    col = mix( col, sky * lambert, 0.12 );
    col += sky * rim * smoothstep( -0.25, 0.4, ndl ) * 1.2;
    return col * day + albedo * 0.003;
  }

  vec3 moon( vec3 P, float ndl ) {
    float maria = smoothstep( 0.45, 0.6, fbm3( P * 1.8 + 3.0, 4 ) );
    float detail = fbm3( P * 14.0, 5 );
    // Craters: bright rims around dark floors from thresholded cellular-looking noise.
    float k = noise3( P * 22.0 );
    float crater = smoothstep( 0.78, 0.82, k ) - 0.6 * smoothstep( 0.85, 0.95, k );
    vec3 albedo = mix( vec3( 0.62 ), vec3( 0.34, 0.34, 0.36 ), maria ) * ( 0.75 + 0.5 * detail ) + crater * 0.08;
    return albedo * max( ndl, 0.0 ) * 1.5 * smoothstep( -0.02, 0.06, ndl );
  }

  vec3 gasGiant( vec3 P, vec3 N, float ndl ) {
    float turb = fbm3( P * vec3( 2.0, 7.0, 2.0 ) + vec3( time * 0.002, 0.0, 0.0 ), 5 );
    float bands = P.y * 9.0 + turb * 2.4;
    vec3 a = vec3( 0.85, 0.72, 0.52 ), b = vec3( 0.62, 0.38, 0.22 ), c = vec3( 0.95, 0.9, 0.8 );
    vec3 albedo = mix( mix( a, b, 0.5 + 0.5 * sin( bands ) ), c, smoothstep( 0.6, 1.0, sin( bands * 0.5 + 1.0 ) ) * 0.5 );
    // A great storm spot.
    vec2 spot = vec2( atan( P.z, P.x ) - 0.8, ( P.y + 0.35 ) * 3.0 );
    albedo = mix( albedo, vec3( 0.75, 0.32, 0.18 ), smoothstep( 0.35, 0.2, length( spot * vec2( 1.0, 1.6 ) ) ) * 0.8 );
    float lambert = max( ndl, 0.0 );
    float rim = pow( 1.0 - max( dot( N, -dir ), 0.0 ), 2.0 );
    return albedo * lambert * 1.4 * smoothstep( -0.1, 0.2, ndl ) + vec3( 0.9, 0.75, 0.55 ) * rim * lambert * 0.25;
  }

  void main() {
    float r = length( vDisc );
    if ( r > halo ) discard;
    float edge = fwidth( r ) * 1.5;
    if ( r > 1.0 ) {
      // Outside the planet: atmosphere glow, brightest at the limb, only where the sun reaches.
      vec3 n = normalize( right * vDisc.x + up * vDisc.y );
      float lit = smoothstep( -0.35, 0.5, dot( n, sun ) );
      float glow = pow( 1.0 - ( r - 1.0 ) / ( halo - 1.0 ), 3.0 ) * lit;
      #if defined( EARTH )
        gl_FragColor = vec4( vec3( 0.3, 0.55, 1.0 ) * 1.3, glow * 0.85 );
      #elif defined( GAS_GIANT )
        gl_FragColor = vec4( vec3( 0.9, 0.75, 0.55 ), glow * 0.35 );
      #else
        discard;
      #endif
      ${OUTPUT}
      return;
    }
    float z = sqrt( 1.0 - r * r );
    vec3 N = normalize( right * vDisc.x + up * vDisc.y - dir * z );
    vec3 P = spin * N;
    float ndl = dot( N, sun );
    #if defined( EARTH )
      vec3 col = earth( P, N, ndl );
    #elif defined( GAS_GIANT )
      vec3 col = gasGiant( P, N, ndl );
    #else
      vec3 col = moon( P, ndl );
    #endif
    gl_FragColor = vec4( col, smoothstep( 1.0, 1.0 - edge, r ) );
    ${OUTPUT}
  }`;

/** Unit direction of a compass azimuth and elevation in degrees, measured like PhysicalSky's sun. */
export const skyDirection = (azimuth: number, elevation: number) =>
  new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - elevation), MathUtils.degToRad(azimuth));

/**
 * A planet or moon drawn at infinity (theme.skyBody): unaffected by fog and camera movement, behind all
 * scenery, in front of the stars. Lit from `sunPosition`'s direction.
 */
export function SkyBody({ body, sunPosition }: { body: SkyBodyDef; sunPosition: Vec3 }) {
  const { geometry, material } = useMemo(() => {
    const dir = skyDirection(body.azimuth, body.elevation);
    const right = new Vector3().crossVectors(dir, Math.abs(dir.y) > 0.999 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).normalize();
    const up = new Vector3().crossVectors(right, dir);
    // Tilt the planet's axis a little and turn it by `spin`, so continents sit at a pleasing angle.
    const spin = new Matrix3().setFromMatrix4(
      new Matrix4().makeRotationY(MathUtils.degToRad(body.spin ?? 0)).multiply(new Matrix4().makeRotationZ(0.41)),
    );
    const material = new ShaderMaterial({
      uniforms: {
        dir: { value: dir },
        right: { value: right },
        up: { value: up },
        sun: { value: new Vector3(...sunPosition).normalize() },
        spin: { value: spin },
        time: effectTime,
        radius: { value: DISTANCE * Math.tan(MathUtils.degToRad(body.angularSize / 2)) },
        halo: { value: HALO[body.kind] },
      },
      defines: { [body.kind === 'earth' ? 'EARTH' : body.kind === 'gasGiant' ? 'GAS_GIANT' : 'MOON']: '' },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      blending: NormalBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    return { geometry: new PlaneGeometry(1, 1), material };
  }, [body, sunPosition]);

  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);

  // Placed in the shader around the camera, so it must never be frustum-culled by its (meaningless) bounds.
  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={-1} />;
}
