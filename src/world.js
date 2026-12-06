import * as THREE from 'three';
import { createTextures } from './textures.js';

export const WATER_LEVEL = -0.26;

const tmpColor = new THREE.Color();

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                   */
/* ------------------------------------------------------------------ */

function scaleBoxUV(geometry, w, h, d) {
  const uv = geometry.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z
  const dims = [
    [d, h], [d, h],
    [w, d], [w, d],
    [w, h], [w, h],
  ];
  for (let face = 0; face < 6; face++) {
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[face][0], uv.getY(i) * dims[face][1]);
    }
  }
  uv.needsUpdate = true;
}

function scaleCylinderUV(geometry, radius, height) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * Math.PI * 2 * radius, uv.getY(i) * height);
  }
  uv.needsUpdate = true;
}

function archPath(cx, width, height, base = 0) {
  const half = width / 2;
  const shoulder = height - half;
  const path = new THREE.Path();
  path.moveTo(cx - half, base);
  path.lineTo(cx - half, base + shoulder);
  path.absarc(cx, base + shoulder, half, Math.PI, 0, true);
  path.lineTo(cx + half, base);
  path.closePath();
  return path;
}

function archShape(width, height) {
  const shape = new THREE.Shape();
  const half = width / 2;
  const shoulder = height - half;
  shape.moveTo(-half, 0);
  shape.lineTo(-half, shoulder);
  shape.absarc(0, shoulder, half, Math.PI, 0, true);
  shape.lineTo(half, 0);
  shape.closePath();
  return shape;
}

export function buildWorld(scene, renderer) {
  const tex = createTextures();
  const root = new THREE.Group();
  root.name = 'world';
  scene.add(root);

  const walkables = [];
  const colliders = [];
  const circles = [];
  const waterRegions = [];
  const timeUniforms = [];
  const floats = [];

  const texPlaster = tex.plaster.clone();
  texPlaster.repeat.set(0.25, 0.25);
  texPlaster.needsUpdate = true;

  const wallMat = new THREE.MeshStandardMaterial({
    map: tex.wall.map,
    normalMap: tex.wall.normalMap,
    roughnessMap: tex.wall.roughnessMap,
    roughness: 0.62,
    metalness: 0.03,
    normalScale: new THREE.Vector2(0.5, 0.5),
  });
  const floorMat = new THREE.MeshStandardMaterial({
    map: tex.floor.map,
    normalMap: tex.floor.normalMap,
    roughnessMap: tex.floor.roughnessMap,
    roughness: 0.7,
    metalness: 0.02,
    normalScale: new THREE.Vector2(0.45, 0.45),
  });
  const poolTileMat = new THREE.MeshStandardMaterial({
    map: tex.pool.map,
    normalMap: tex.pool.normalMap,
    roughnessMap: tex.pool.roughnessMap,
    roughness: 0.4,
    metalness: 0.02,
    normalScale: new THREE.Vector2(0.3, 0.3),
  });
  const plasterMat = new THREE.MeshStandardMaterial({
    map: texPlaster,
    roughness: 0.92,
    metalness: 0.0,
  });
  const copingMat = new THREE.MeshStandardMaterial({
    color: 0xe3dbc6,
    roughness: 0.33,
    metalness: 0.02,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x2c3433,
    roughness: 0.42,
    metalness: 0.85,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xc7cfcc,
    roughness: 0.18,
    metalness: 1.0,
  });
  const plasticMat = new THREE.MeshStandardMaterial({
    color: 0xe9e3d0,
    roughness: 0.55,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const orangeMat = new THREE.MeshStandardMaterial({
    color: 0xe0602c,
    roughness: 0.42,
    metalness: 0.0,
  });
  const tealMat = new THREE.MeshStandardMaterial({
    color: 0x2f7f77,
    roughness: 0.4,
    metalness: 0.0,
  });

  const skyMat = new THREE.MeshBasicMaterial({
    map: tex.sky,
    color: new THREE.Color(1.38, 1.32, 1.12),
    side: THREE.DoubleSide,
    fog: false,
  });
  const hazeMat = new THREE.MeshBasicMaterial({
    map: tex.haze,
    color: new THREE.Color(1.16, 1.12, 0.98),
    side: THREE.DoubleSide,
    fog: false,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1c2524,
    roughness: 0.6,
    metalness: 0.4,
  });

  const add = (mesh) => {
    root.add(mesh);
    return mesh;
  };

  function box(w, h, d, x, yBottom, z, material, { cast = true, receive = true, walk = false, rotY = 0 } = {}) {
    const geo = new THREE.BoxGeometry(w, h, d);
    scaleBoxUV(geo, w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, yBottom + h / 2, z);
    if (rotY) mesh.rotation.y = rotY;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    add(mesh);
    if (walk) walkables.push(mesh);
    return mesh;
  }

  function cylinder(radius, height, x, yBottom, z, material, { collide = false, collideRadius = null, walk = false } = {}) {
    const geo = new THREE.CylinderGeometry(radius, radius, height, 24, 1, true);
    scaleCylinderUV(geo, radius, height);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, yBottom + height / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    add(mesh);
    if (collide) circles.push({ x, z, r: collideRadius ?? radius });
    if (walk) walkables.push(mesh);
    return mesh;
  }

  function collider(minX, maxX, minZ, maxZ) {
    colliders.push({ minX, maxX, minZ, maxZ });
  }

  function colliderForBox(w, d, x, z) {
    collider(x - w / 2, x + w / 2, z - d / 2, z + d / 2);
  }

  /* ---------------------------------------------------------------- */
  /* Materials / finishes on the main room                             */
  /* ---------------------------------------------------------------- */

  // Dry floor around the atrium pool
  const FLOOR_Y = 0;
  box(34, 0.4, 3.5, 0, -0.4, 11.25, floorMat, { cast: false, walk: true }); // south
  box(34, 0.4, 3.5, 0, -0.4, -11.25, floorMat, { cast: false, walk: true }); // north
  box(5.8, 0.4, 19.0, -14.1, -0.4, 0, floorMat, { cast: false, walk: true }); // west
  box(5.8, 0.4, 19.0, 14.1, -0.4, 0, floorMat, { cast: false, walk: true }); // east

  // Main pool basin
  const pool = { minX: -11.2, maxX: 11.2, minZ: -9.2, maxZ: 9.2, floorY: -0.72 };
  box(22.6, 0.3, 18.6, 0, -1.02, 0, poolTileMat, { cast: false, walk: true });
  box(0.34, 1.02, 18.6, pool.minX - 0.17, -1.02, 0, poolTileMat, { cast: false });
  box(0.34, 1.02, 18.6, pool.maxX + 0.17, -1.02, 0, poolTileMat, { cast: false });
  box(22.6, 1.02, 0.34, 0, -1.02, pool.minZ - 0.17, poolTileMat, { cast: false });
  box(22.6, 1.02, 0.34, 0, -1.02, pool.maxZ + 0.17, poolTileMat, { cast: false });

  // Coping
  const copingH = 0.06;
  const copingW = 0.5;
  box(24.0, copingH, copingW, 0, 0, 9.45, copingMat, { cast: false, walk: true });
  box(24.0, copingH, copingW, 0, 0, -9.45, copingMat, { cast: false, walk: true });
  box(copingW, copingH, 19.4, 11.45, 0, 0, copingMat, { cast: false, walk: true });
  box(copingW, copingH, 19.4, -11.45, 0, 0, copingMat, { cast: false, walk: true });

  // Two low tiled steps at the south edge
  box(3.0, 0.52, 0.55, 0, -1.02, 8.95, poolTileMat, { cast: false, walk: true });
  box(3.0, 0.72, 0.55, 0, -1.02, 9.5, poolTileMat, { cast: false, walk: true });

  waterRegions.push({
    name: 'atrium',
    minX: pool.minX,
    maxX: pool.maxX,
    minZ: pool.minZ,
    maxZ: pool.maxZ,
    depth: WATER_LEVEL - pool.floorY,
    floorY: pool.floorY,
  });

  // Columns standing in the water
  for (const sx of [-1, 1]) {
    for (const cz of [-5.2, 0, 5.2]) {
      const cx = sx * 9.3;
      box(1.5, 0.34, 1.5, cx, -0.72, cz, poolTileMat, { cast: false });
      box(1.5, 0.34, 1.5, cx, -0.38, cz, poolTileMat, { cast: false });
      cylinder(0.5, 7.66, cx, -0.04, cz, wallMat);
      // capital
      box(1.25, 0.22, 1.25, cx, 7.62, cz, copingMat);
      circles.push({ x: cx, z: cz, r: 0.83 });
    }
  }

  /* ---------------------------------------------------------------- */
  /* Atrium walls                                                      */
  /* ---------------------------------------------------------------- */

  // South wall — wainscot + plaster
  box(34, 2.3, 0.4, 0, 0, 13.2, wallMat);
  box(34, 5.7, 0.4, 0, 2.3, 13.2, plasterMat);
  box(34, 0.09, 0.5, 0, 2.28, 13.18, copingMat);
  collider(-17.2, 17.2, 12.95, 13.45);

  // South wall arched decorative windows
  function fakeArchWindow(x, y, z, rotY, width, height, withBars = true) {
    const group = new THREE.Group();
    const plateShape = archShape(width + 0.28, height + 0.24);
    const backing = new THREE.Mesh(new THREE.ShapeGeometry(plateShape, 20), darkMat);
    backing.position.z = 0.012;
    group.add(backing);

    const glowGeo = new THREE.ShapeGeometry(archShape(width, height), 24);
    const glow = new THREE.Mesh(glowGeo, hazeMat);
    glow.position.z = 0.04;
    group.add(glow);

    if (withBars) {
      const barMat = darkMat;
      for (const bx of [-width * 0.25, width * 0.25]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.055, height * 0.82, 0.05), barMat);
        bar.position.set(bx, height * 0.42, 0.07);
        group.add(bar);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, 0.055, 0.05), barMat);
      bar.position.set(0, height * 0.55, 0.07);
      group.add(bar);
    }

    group.position.set(x, y, z);
    group.rotation.y = rotY;
    add(group);
    return group;
  }

  fakeArchWindow(-9, 2.5, 12.98, Math.PI, 3.2, 4.2);
  fakeArchWindow(0, 2.5, 12.98, Math.PI, 3.2, 4.2);
  fakeArchWindow(9, 2.5, 12.98, Math.PI, 3.2, 4.2);

  // North feature wall (extruded, three arches)
  function buildArchWall({
    width, height, thickness, holes, x, z, rotY = 0, material = wallMat,
  }) {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, 0);
    shape.lineTo(width / 2, 0);
    shape.lineTo(width / 2, height);
    shape.lineTo(-width / 2, height);
    shape.closePath();
    for (const hole of holes) {
      shape.holes.push(archPath(hole.cx, hole.width, hole.height, 0));
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: false,
      curveSegments: 26,
      steps: 1,
    });
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    add(mesh);
    return mesh;
  }

  const northHoles = [
    { cx: 0, width: 4.6, height: 5.8 },
    { cx: -10, width: 3.3, height: 4.7 },
    { cx: 10, width: 3.3, height: 4.7 },
  ];
  buildArchWall({ width: 34, height: 8, thickness: 0.5, holes: northHoles, x: 0, z: -13.5 });
  // wall colliders (solid segments)
  const northSegments = [
    [-17, -11.65], [-8.35, -2.3], [2.3, 8.35], [11.65, 17],
  ];
  for (const [a, b] of northSegments) collider(a, b, -13.55, -12.95);

  // north side-alcoves with glowing back walls
  for (const cx of [-10, 10]) {
    const half = 1.65;
    // floor, sides, back, glow
    box(3.3, 0.4, 1.4, cx, -0.4, -14.2, floorMat, { cast: false, walk: true });
    box(0.2, 5.0, 1.4, cx - half, 0, -14.2, plasterMat, { cast: false });
    box(0.2, 5.0, 1.4, cx + half, 0, -14.2, plasterMat, { cast: false });
    box(3.3, 5.0, 0.2, cx, 0, -14.9, plasterMat);
    // glow plane on alcove back
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 4.6), hazeMat);
    glow.position.set(cx, 2.4, -14.78);
    add(glow);
    collider(cx - half - 0.1, cx + half + 0.1, -15.1, -14.75);
    collider(cx - half - 0.1, cx - half + 0.1, -14.9, -13.0);
    collider(cx + half - 0.1, cx + half + 0.1, -14.9, -13.0);
  }

  // door frame trim for center arch
  box(4.9, 0.16, 0.62, 0, 5.82, -13.25, copingMat);

  // East wall with center arch
  buildArchWall({
    width: 26, height: 8, thickness: 0.5, holes: [{ cx: 0, width: 4.4, height: 5.6 }],
    x: 17.5, z: 0, rotY: -Math.PI / 2,
  });
  collider(16.95, 17.55, -13, -2.2);
  collider(16.95, 17.55, 2.2, 13);

  // West wall with three arches / window alcoves
  buildArchWall({
    width: 26, height: 8, thickness: 0.5,
    holes: [
      { cx: -8, width: 3.1, height: 4.6 },
      { cx: 0, width: 3.1, height: 4.6 },
      { cx: 8, width: 3.1, height: 4.6 },
    ],
    x: -17.5, z: 0, rotY: Math.PI / 2,
  });
  const westSegments = [
    [-13, -9.55], [-6.45, -1.55], [1.55, 6.45], [9.55, 13],
  ];
  for (const [a, b] of westSegments) collider(-17.55, -16.95, a, b);

  for (const wz of [-8, 0, 8]) {
    const half = 1.55;
    box(1.4, 0.4, 3.1, -18.2, -0.4, wz, floorMat, { cast: false, walk: true });
    box(1.4, 5.0, 0.2, -18.2, 0, wz - half, plasterMat, { cast: false });
    box(1.4, 5.0, 0.2, -18.2, 0, wz + half, plasterMat, { cast: false });
    box(0.2, 5.0, 3.3, -18.9, 0, wz, plasterMat);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 4.4), hazeMat);
    glow.rotation.y = Math.PI / 2;
    glow.position.set(-18.72, 2.3, wz);
    add(glow);
    collider(-19.1, -18.75, wz - half - 0.1, wz + half + 0.1);
    collider(-18.9, -17.0, wz - half - 0.1, wz - half + 0.1);
    collider(-18.9, -17.0, wz + half - 0.1, wz + half + 0.1);
  }

  /* ---------------------------------------------------------------- */
  /* Ceiling + skylights — atrium                                      */
  /* ---------------------------------------------------------------- */

  const atriumCeilingY = 8;
  const skylights = [
    { x: -8, z: 0, w: 2.8, d: 17.4 },
    { x: 0, z: 0, w: 2.8, d: 17.4 },
    { x: 8, z: 0, w: 2.8, d: 17.4 },
  ];

  // ceiling pieces around strips
  const stripXs = [-9.4, -6.6, -1.4, 1.4, 6.6, 9.4];
  box(34, 0.5, 4.5, 0, atriumCeilingY - 0.5, 10.75, plasterMat, { cast: true });
  box(34, 0.5, 4.5, 0, atriumCeilingY - 0.5, -10.75, plasterMat, { cast: true });
  const xPanels = [[-17, -9.4], [-6.6, -1.4], [1.4, 6.6], [9.4, 17]];
  for (const [a, b] of xPanels) {
    box(b - a, 0.5, 17, (a + b) / 2, atriumCeilingY - 0.5, 0, plasterMat, { cast: true });
  }

  // skylight frames & mullions
  for (const sk of skylights) {
    box(0.13, 0.22, sk.d, sk.x - sk.w / 2, atriumCeilingY - 0.22, 0, metalMat);
    box(0.13, 0.22, sk.d, sk.x + sk.w / 2, atriumCeilingY - 0.22, 0, metalMat);
    for (let z = -sk.d / 2 + 1.1; z < sk.d / 2; z += 2.1) {
      box(sk.w, 0.16, 0.1, sk.x, atriumCeilingY - 0.19, z, metalMat);
    }
  }

  // sky plane above everything
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), skyMat);
  sky.name = 'sky';
  sky.rotation.x = Math.PI / 2;
  sky.position.set(0, 11.4, -8);
  add(sky);

  // skylight light shafts
  const sunPos = new THREE.Vector3(-26, 38, 18);
  const sunTarget = new THREE.Vector3(0, 0, -3);
  const sunDir = sunPos.clone().sub(sunTarget).normalize();
  const shaftDir = sunDir.clone().negate();

  const shaftMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(1.0, 0.93, 0.78) },
      uOpacity: { value: 0.024 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float fade = pow(1.0 - vUv.y, 1.45);
        float dust = 0.72 + 0.28 * sin(vWorld.x * 2.1 + uTime * 0.45) * sin(vWorld.z * 1.6 - uTime * 0.32);
        float a = edge * fade * uOpacity * dust;
        gl_FragColor = vec4(uColor * (0.9 + dust * 0.3), a);
      }
    `,
  });
  timeUniforms.push(shaftMat.uniforms.uTime);

  function addShaft(x0, x1, z0, z1, yTop) {
    const t = yTop / (-shaftDir.y);
    const ox = shaftDir.x * t;
    const oz = shaftDir.z * t;
    const top = [
      [x0, yTop, z0], [x1, yTop, z0], [x1, yTop, z1], [x0, yTop, z1],
    ];
    const bottom = top.map(([x, , z]) => [x + ox, 0.02, z + oz]);
    const positions = [];
    const uvs = [];
    const indices = [];
    let base = 0;
    for (let i = 0; i < 4; i++) {
      const a = top[i];
      const b = top[(i + 1) % 4];
      const c = bottom[(i + 1) % 4];
      const d = bottom[i];
      positions.push(...a, ...b, ...c, ...d);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      base += 4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, shaftMat);
    mesh.name = 'lightshaft';
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    add(mesh);
  }

  for (const sk of skylights) {
    addShaft(sk.x - sk.w / 2, sk.x + sk.w / 2, -sk.d / 2, sk.d / 2, atriumCeilingY - 0.3);
  }

  /* ---------------------------------------------------------------- */
  /* North corridor                                                    */
  /* ---------------------------------------------------------------- */

  const corridor = { minX: -6.5, maxX: 6.5, minZ: -27.5, maxZ: -13.5 };
  // dry entry strip
  box(13, 0.4, 1.6, 0, -0.4, -14.3, floorMat, { cast: false, walk: true });
  box(4.8, 0.4, 0.9, 0, -0.4, -13.25, floorMat, { cast: false, walk: true });
  // shallow water floor
  box(13, 0.3, 12.6, 0, -0.82, -21.3, poolTileMat, { cast: false, walk: true });
  // entry steps down
  box(13, 0.2, 0.5, 0, -0.38, -15.3, poolTileMat, { cast: false, walk: true });
  box(13, 0.37, 0.5, 0, -0.38, -14.8, poolTileMat, { cast: false, walk: true });
  waterRegions.push({
    name: 'corridor',
    minX: -6.2,
    maxX: 6.2,
    minZ: -27.2,
    maxZ: -15.0,
    depth: WATER_LEVEL + 0.52,
    floorY: -0.52,
  });

  // side walls with tiled wainscot
  for (const sx of [-1, 1]) {
    box(0.4, 2.4, 14.2, sx * 6.7, -0.6, -20.6, wallMat);
    box(0.4, 2.8, 14.2, sx * 6.7, 1.8, -20.6, plasterMat);
    box(0.09, 0.09, 14.2, sx * 6.62, 2.35, -20.6, copingMat);
    collider(sx === -1 ? -6.95 : 6.45, sx === -1 ? -6.45 : 6.95, -27.8, -13.4);
  }
  // far wall
  box(13.4, 5.2, 0.4, 0, 0, -27.7, plasterMat);
  collider(-6.9, 6.9, -28.0, -27.4);
  // end-wall glow
  const endWindow = new THREE.Group();
  const endBacking = new THREE.Mesh(new THREE.ShapeGeometry(archShape(4.1, 4.4), 24), darkMat);
  endBacking.position.z = 0.012;
  endWindow.add(endBacking);
  const endGlow = new THREE.Mesh(new THREE.ShapeGeometry(archShape(3.8, 4.1), 24), hazeMat);
  endGlow.position.z = 0.05;
  endWindow.add(endGlow);
  for (const bx of [-1.5, 1.5]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.4, 0.06), darkMat);
    bar.position.set(bx, 1.7, 0.08);
    endWindow.add(bar);
  }
  endWindow.position.set(0, 0.55, -27.46);
  add(endWindow);

  // corridor ceiling with slot
  box(13.4, 0.4, 2.4, 0, 4.6, -16.2, plasterMat);
  box(13.4, 0.4, 1.9, 0, 4.6, -26.55, plasterMat);
  box(5.4, 0.4, 8.2, -4.0, 4.6, -21.5, plasterMat);
  box(5.4, 0.4, 8.2, 4.0, 4.6, -21.5, plasterMat);
  const corridorSlot = { x: 0, z: -21.5, w: 2.6, d: 8.2 };
  box(0.12, 0.18, corridorSlot.d, -1.3, 4.42, -21.5, metalMat);
  box(0.12, 0.18, corridorSlot.d, 1.3, 4.42, -21.5, metalMat);
  for (let z = -25; z <= -18; z += 2.1) box(2.6, 0.14, 0.09, 0, 4.44, z, metalMat);
  addShaft(-1.3, 1.3, -25.6, -17.4, 4.35);

  // corridor square pillars
  for (const px of [-3.2, 3.2]) {
    for (const pz of [-18, -22, -26]) {
      box(0.65, 5.2, 0.65, px, -0.6, pz, wallMat);
      box(0.78, 0.14, 0.78, px, 4.46, pz, copingMat);
      circles.push({ x: px, z: pz, r: 0.52 });
    }
  }

  // corridor furniture: a lonely bench
  const bench = new THREE.Group();
  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.38), copingMat);
  benchTop.position.y = 0.45;
  benchTop.castShadow = true;
  bench.add(benchTop);
  for (const bx of [-0.8, 0.8]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 0.32), metalMat);
    leg.position.set(bx, 0.225, 0);
    leg.castShadow = true;
    bench.add(leg);
  }
  bench.position.set(4.9, -0.52, -16.4);
  bench.rotation.y = 0.2;
  add(bench);

  /* ---------------------------------------------------------------- */
  /* East — the deep end                                               */
  /* ---------------------------------------------------------------- */

  const eastRoom = { minX: 17.5, maxX: 30, minZ: -9.5, maxZ: 9.5 };
  // walkways
  box(2.5, 0.4, 19, 18.75, -0.4, 0, floorMat, { cast: false, walk: true });
  box(1.2, 0.4, 4.8, 17.25, -0.4, 0, floorMat, { cast: false, walk: true });
  box(2.0, 0.4, 19, 29, -0.4, 0, floorMat, { cast: false, walk: true });
  box(10.5, 0.4, 3.0, 24.25, -0.4, 8, floorMat, { cast: false, walk: true });
  box(10.5, 0.4, 3.0, 24.25, -0.4, -8, floorMat, { cast: false, walk: true });

  const deepPool = { minX: 19.5, maxX: 28, minZ: -6.5, maxZ: 6.5, floorY: -1.5 };
  box(8.9, 0.3, 13.4, 23.75, -1.8, 0, poolTileMat, { cast: false, walk: true });
  box(0.34, 1.8, 13.4, deepPool.minX - 0.17, -1.8, 0, poolTileMat, { cast: false });
  box(0.34, 1.8, 13.4, deepPool.maxX + 0.17, -1.8, 0, poolTileMat, { cast: false });
  box(8.9, 1.8, 0.34, 23.75, -1.8, deepPool.minZ - 0.17, poolTileMat, { cast: false });
  box(8.9, 1.8, 0.34, 23.75, -1.8, deepPool.maxZ + 0.17, poolTileMat, { cast: false });
  box(9.4, copingH, 0.5, 23.75, 0, 6.75, copingMat, { cast: false, walk: true });
  box(9.4, copingH, 0.5, 23.75, 0, -6.75, copingMat, { cast: false, walk: true });
  box(0.5, copingH, 13.4, 19.25, 0, 0, copingMat, { cast: false, walk: true });
  box(0.5, copingH, 13.4, 28.25, 0, 0, copingMat, { cast: false, walk: true });

  waterRegions.push({
    name: 'deep',
    minX: deepPool.minX,
    maxX: deepPool.maxX,
    minZ: deepPool.minZ,
    maxZ: deepPool.maxZ,
    depth: WATER_LEVEL - deepPool.floorY,
    floorY: deepPool.floorY,
  });

  // broad submerged steps at the west side
  const stepX0 = 19.5;
  for (let i = 0; i < 6; i++) {
    const top = -0.02 - 0.245 * (i + 1);
    box(0.42, top + 1.8, 2.6, stepX0 + 0.21 + i * 0.42, -1.8, 0, poolTileMat, { cast: false, walk: true });
  }
  // and a short ladder on the east side
  for (const rx of [27.75, 28.15]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.55, 10, 1), chromeMat);
    rail.position.set(rx, 0.52, 6.42);
    rail.castShadow = true;
    add(rail);
  }
  for (const ry of [0.12, 0.5, 0.9]) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.4, 10, 1), chromeMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(27.95, ry, 6.42);
    rung.castShadow = true;
    add(rung);
  }

  // deep room columns
  for (const cz of [-3.6, 3.6]) {
    box(1.4, 0.3, 1.4, 24, -1.5, cz, poolTileMat, { cast: false });
    box(1.4, 0.3, 1.4, 24, -1.2, cz, poolTileMat, { cast: false });
    cylinder(0.44, 7.3, 24, -0.9, cz, wallMat);
    box(1.1, 0.18, 1.1, 24, 6.22, cz, copingMat);
    circles.push({ x: 24, z: cz, r: 0.74 });
  }

  // walls
  box(12.9, 2.3, 0.4, 23.75, 0, -9.7, wallMat);
  box(12.9, 4.1, 0.4, 23.75, 2.3, -9.7, plasterMat);
  collider(17.3, 30.2, -9.95, -9.45);
  box(12.9, 2.3, 0.4, 23.75, 0, 9.7, wallMat);
  box(12.9, 4.1, 0.4, 23.75, 2.3, 9.7, plasterMat);
  collider(17.3, 30.2, 9.45, 9.95);
  box(0.4, 6.4, 19.4, 30.2, 0, 0, plasterMat);
  collider(29.95, 30.45, -9.7, 9.7);

  // east wall windows
  fakeArchWindow(29.96, 2.3, -4.5, -Math.PI / 2, 2.6, 4.0);
  fakeArchWindow(29.96, 2.3, 4.5, -Math.PI / 2, 2.6, 4.0);

  // ceiling with one big skylight
  box(12.5, 0.45, 3.6, 23.75, 6.4, 7.7, plasterMat);
  box(12.5, 0.45, 3.6, 23.75, 6.4, -7.7, plasterMat);
  box(3.5, 0.45, 11.8, 18.75, 6.4, 0, plasterMat);
  box(2.7, 0.45, 11.8, 28.65, 6.4, 0, plasterMat);
  const eastSky = { x: 23.75, z: 0, w: 6.8, d: 11.8 };
  box(0.14, 0.2, eastSky.d, 20.35, 6.2, 0, metalMat);
  box(0.14, 0.2, eastSky.d, 27.15, 6.2, 0, metalMat);
  for (let z = -4.7; z <= 5; z += 2.4) box(6.8, 0.15, 0.1, 23.75, 6.22, z, metalMat);
  addShaft(20.35, 27.15, -5.9, 5.9, 6.2);

  // east room hanging lamp (dead) — quiet detail
  const lampWire = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 6), darkMat);
  lampWire.position.set(28.7, 5.85, -8.2);
  add(lampWire);
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.22, 16, 1, true), darkMat);
  lampShade.position.set(28.7, 5.28, -8.2);
  add(lampShade);

  /* ---------------------------------------------------------------- */
  /* Props & life                                                      */
  /* ---------------------------------------------------------------- */

  // A plastic chair, alone
  const chair = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.46), plasticMat);
  seat.position.y = 0.44;
  seat.castShadow = true;
  seat.receiveShadow = true;
  chair.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.52, 0.045), plasticMat);
  back.position.set(0, 0.7, -0.21);
  back.rotation.x = -0.08;
  back.castShadow = true;
  chair.add(back);
  for (const lx of [-0.21, 0.21]) {
    for (const lz of [-0.18, 0.18]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.44, 8), plasticMat);
      leg.position.set(lx, 0.22, lz);
      leg.castShadow = true;
      chair.add(leg);
    }
  }
  chair.position.set(-8.6, 0, 11.0);
  chair.rotation.y = 0.65;
  add(chair);

  // wall sign near the north doorway
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 0.7),
    new THREE.MeshStandardMaterial({ map: tex.sign, roughness: 0.6, metalness: 0.0 })
  );
  sign.position.set(-4.4, 2.0, -12.97);
  sign.rotation.z = -0.004;
  add(sign);

  // shimmering reflected light on the walls above the water
  {
    const causticMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.13 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        float caustic(vec2 uv, float t) {
          vec2 p = mod(uv * 6.2831853, 6.2831853) - 250.0;
          vec2 i = p;
          float c = 1.0;
          float inten = 0.0045;
          for (int n = 0; n < 3; n++) {
            float tt = t * (1.0 - (3.5 / float(n + 1)));
            i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
            c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
          }
          c /= 3.0;
          c = 1.17 - pow(c, 1.4);
          return pow(abs(c), 8.0);
        }
        void main() {
          float c = clamp(caustic(vUv * vec2(2.4, 1.2), uTime * 0.55), 0.0, 4.0);
          float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          edge *= smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
          vec3 col = min(vec3(0.55, 0.88, 0.82) * (0.4 + c * 1.7), vec3(3.0));
          gl_FragColor = vec4(col, clamp(c * edge * uOpacity, 0.0, 0.35));
        }
      `,
    });
    timeUniforms.push(causticMat.uniforms.uTime);
    for (const cx of [-6.4, 6.4]) {
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.2), causticMat);
      glow.name = 'wallcaustic';
      glow.position.set(cx, 1.8, -12.94);
      add(glow);
    }
  }

  // pool rings
  function makeFloat(x, z, material, radius = 0.42, tube = 0.11) {
    const geo = new THREE.TorusGeometry(radius, tube, 12, 32);
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, WATER_LEVEL + 0.015, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    add(mesh);
    floats.push({ mesh, x, z, phase: Math.random() * Math.PI * 2, r: 0.2 });
    return mesh;
  }
  makeFloat(5.7, 2.6, orangeMat, 0.44, 0.115);
  makeFloat(-6.6, -4.0, tealMat, 0.34, 0.085);

  // floating leaf-like debris? keep clean.

  // Ambient dust in the shafts
  {
    const count = 300;
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const inCorridor = i % 5 === 0;
      if (inCorridor) {
        pos[i * 3] = (Math.random() - 0.5) * 10;
        pos[i * 3 + 1] = Math.random() * 4;
        pos[i * 3 + 2] = -14 - Math.random() * 12;
      } else {
        pos[i * 3] = (Math.random() - 0.5) * 32;
        pos[i * 3 + 1] = Math.random() * 7;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 24;
      }
      size[i] = 0.55 + Math.random() * 1.15;
      phase[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uMap: { value: tex.glow } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute float aSize;
        attribute float aPhase;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.09 + aPhase) * 0.6;
          p.y += sin(uTime * 0.06 + aPhase * 1.7) * 0.28;
          p.z += cos(uTime * 0.08 + aPhase * 0.8) * 0.6;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(aSize * (11.0 / max(0.1, -mv.z)), 1.0, 7.0);
          gl_Position = projectionMatrix * mv;
          vAlpha = 0.10 + 0.24 * abs(sin(uTime * 0.35 + aPhase));
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vec3(1.0, 0.97, 0.88), t.a * vAlpha);
        }
      `,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'dust';
    points.frustumCulled = false;
    add(points);
    timeUniforms.push(mat.uniforms.uTime);
  }

  /* ---------------------------------------------------------------- */
  /* Lighting                                                          */
  /* ---------------------------------------------------------------- */

  const hemi = new THREE.HemisphereLight(0xe6f2ee, 0xb3a385, 0.5);
  scene.add(hemi);

  const ambient = new THREE.AmbientLight(0xfff2de, 0.30);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xffe8c2, 4.6);
  sun.position.copy(sunPos);
  sun.target.position.copy(sunTarget);
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -34;
  sun.shadow.camera.right = 34;
  sun.shadow.camera.top = 32;
  sun.shadow.camera.bottom = -32;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 95;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xd8ecff, 0.20);
  fill.position.set(14, 18, -24);
  scene.add(fill);

  // give the water a little cool bounce light
  const bounce = new THREE.PointLight(0x9ad9cf, 3.0, 26, 1.8);
  bounce.position.set(0, 1.1, 0);
  scene.add(bounce);

  /* ---------------------------------------------------------------- */
  /* Animation & zones                                                 */
  /* ---------------------------------------------------------------- */

  const update = (elapsed) => {
    for (const u of timeUniforms) u.value = elapsed;
    for (const f of floats) {
      f.mesh.position.y = WATER_LEVEL + 0.012 + Math.sin(elapsed * 0.7 + f.phase) * 0.012;
      f.mesh.position.x = f.x + Math.sin(elapsed * 0.11 + f.phase) * f.r;
      f.mesh.position.z = f.z + Math.cos(elapsed * 0.09 + f.phase * 1.3) * f.r;
      f.mesh.rotation.z = Math.sin(elapsed * 0.4 + f.phase) * 0.02;
      f.mesh.rotation.x = Math.cos(elapsed * 0.36 + f.phase) * 0.02;
    }
    // very gentle shimmer in the windows
    hazeMat.color.setRGB(
      1.08 + Math.sin(elapsed * 0.23) * 0.02,
      1.05 + Math.sin(elapsed * 0.19 + 1.2) * 0.02,
      0.94
    );
  };

  const zoneAt = (x, z) => {
    if (z < -13.6) return 'THE LONG HALL';
    if (x > 17.4) return 'THE DEEP END';
    if (x < -16.9) return 'THE WINDOW ROOM';
    return 'THE SUNLIT POOL';
  };

  const sunPatches = [
    ...skylights.map((sk) => ({
      minX: sk.x - sk.w / 2, maxX: sk.x + sk.w / 2,
      minZ: -sk.d / 2, maxZ: sk.d / 2, y: atriumCeilingY,
    })),
    { minX: -1.3, maxX: 1.3, minZ: -25.6, maxZ: -17.4, y: 4.6 },
    { minX: 20.35, maxX: 27.15, minZ: -5.9, maxZ: 5.9, y: 6.4 },
  ];

  return {
    root,
    textures: tex,
    materials: { wallMat, floorMat, poolTileMat, plasterMat, copingMat, metalMat, chromeMat },
    walkables,
    colliders,
    circles,
    waterRegions,
    floats,
    sunDir,
    shaftDir,
    sunPatches,
    sun,
    zoneAt,
    update,
  };
}
