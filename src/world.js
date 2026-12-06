import * as THREE from 'three';
import { createTextures } from './textures.js';

export const WATER_LEVEL = -0.26;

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

/**
 * A large, deliberately over-built pool complex.
 *
 * Rooms:
 *   - The Grand Pool      (central atrium, x -28..28, z -20..20)
 *   - The Long Hall       (north,         x -9..9,   z -54..-20)
 *   - The Deep End        (east,          x 28..56,  z -16..16)
 *   - The Mirror Gallery  (west,          x -56..-28, z -16..16)
 *
 * Every floor slab runs under its walls, and every doorway has a
 * continuous threshold slab, so there are no seams between wall and floor.
 */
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
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x727b73,
    roughness: 0.55,
    metalness: 0.04,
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

  // Floor slab: top at 0 by default, sunk below the walls so the seam can't show.
  function slab(w, d, x, z, material = floorMat, { top = 0, thick = 0.5, walk = true } = {}) {
    return box(w, thick, d, x, top - thick, z, material, { cast: false, receive: true, walk });
  }

  // Wall block whose base is buried in the floor slab underneath it.
  function wall(w, h, d, x, z, material = wallMat, { rotY = 0, cast = true } = {}) {
    return box(w, h + 0.3, d, x, -0.3, z, material, { cast, receive: true, rotY });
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

  /* ---------------------------------------------------------------- */
  /* Shared set pieces                                                 */
  /* ---------------------------------------------------------------- */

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
      for (const bx of [-width * 0.25, width * 0.25]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.055, height * 0.82, 0.05), darkMat);
        bar.position.set(bx, height * 0.42, 0.07);
        group.add(bar);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, 0.055, 0.05), darkMat);
      bar.position.set(0, height * 0.55, 0.07);
      group.add(bar);
    }

    group.position.set(x, y, z);
    group.rotation.y = rotY;
    add(group);
    return group;
  }

  function buildArchWall({
    width, height, thickness, holes, x, z, rotY = 0, material = wallMat,
  }) {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, -0.3);
    shape.lineTo(width / 2, -0.3);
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

  function makeBench(x, z, rotY = 0, y = 0) {
    const bench = new THREE.Group();
    const benchTop = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.09, 0.42), copingMat);
    benchTop.position.y = 0.45;
    benchTop.castShadow = true;
    bench.add(benchTop);
    for (const bx of [-0.88, 0.88]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.45, 0.36), metalMat);
      leg.position.set(bx, 0.225, 0);
      leg.castShadow = true;
      bench.add(leg);
    }
    bench.position.set(x, y, z);
    bench.rotation.y = rotY;
    add(bench);
    return bench;
  }

  function makeChair(x, z, rotY = 0) {
    const chair = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 0.48), plasticMat);
    seat.position.y = 0.44;
    seat.castShadow = true;
    seat.receiveShadow = true;
    chair.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.54, 0.045), plasticMat);
    back.position.set(0, 0.7, -0.22);
    back.rotation.x = -0.08;
    back.castShadow = true;
    chair.add(back);
    for (const lx of [-0.22, 0.22]) {
      for (const lz of [-0.19, 0.19]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.44, 8), plasticMat);
        leg.position.set(lx, 0.22, lz);
        leg.castShadow = true;
        chair.add(leg);
      }
    }
    chair.position.set(x, 0, z);
    chair.rotation.y = rotY;
    add(chair);
    return chair;
  }

  /* ---------------------------------------------------------------- */
  /* The Grand Pool — central atrium                                   */
  /* ---------------------------------------------------------------- */

  const ATRIUM = { halfX: 28, halfZ: 20, wall: 0.6, height: 11 };
  const POOL = { minX: -18, maxX: 18, minZ: -14, maxZ: 14, floorY: -1.0 };

  // Deck slabs overlap under the perimeter walls and the pool coping.
  slab(58.4, 7.2, 0, 17.6);               // south
  slab(58.4, 7.2, 0, -17.6);              // north
  slab(11.2, 28, -23.6, 0);               // west
  slab(11.2, 28, 23.6, 0);                // east
  // Threshold strips bridge the wall openings into the side rooms.
  slab(7.4, 2.4, 0, -20.9);
  slab(2.4, 7.4, 28.9, 0);
  slab(2.4, 32, -28.9, 0);

  // Main basin
  box(36.6, 0.3, 28.6, 0, -1.3, 0, poolTileMat, { cast: false, walk: true });
  box(0.36, 1.04, 28.6, POOL.minX - 0.18, -1.04, 0, poolTileMat, { cast: false });
  box(0.36, 1.04, 28.6, POOL.maxX + 0.18, -1.04, 0, poolTileMat, { cast: false });
  box(36.6, 1.04, 0.36, 0, -1.04, POOL.minZ - 0.18, poolTileMat, { cast: false });
  box(36.6, 1.04, 0.36, 0, -1.04, POOL.maxZ + 0.18, poolTileMat, { cast: false });

  // Broad south steps into the atrium pool
  for (let i = 0; i < 4; i++) {
    const top = -0.2 - i * 0.2;
    box(6.2, top + 1.0, 0.7, 0, -1.0, 13.65 - i * 0.7, poolTileMat, { cast: false, walk: true });
  }

  // Coping
  const copingH = 0.07;
  const copingW = 0.56;
  box(37.0, copingH, copingW, 0, 0, 14.08, copingMat, { cast: false, walk: true });
  box(37.0, copingH, copingW, 0, 0, -14.08, copingMat, { cast: false, walk: true });
  box(copingW, copingH, 29.1, 18.08, 0, 0, copingMat, { cast: false, walk: true });
  box(copingW, copingH, 29.1, -18.08, 0, 0, copingMat, { cast: false, walk: true });

  waterRegions.push({
    name: 'atrium',
    minX: POOL.minX,
    maxX: POOL.maxX,
    minZ: POOL.minZ,
    maxZ: POOL.maxZ,
    depth: WATER_LEVEL - POOL.floorY,
    floorY: POOL.floorY,
  });

  // Atrium colonnade
  for (const sx of [-1, 1]) {
    for (const cz of [-10, 0, 10]) {
      const cx = sx * 24;
      box(1.9, 0.3, 1.9, cx, 0, cz, copingMat, { cast: false, walk: true });
      box(1.7, 0.22, 1.7, cx, 0.3, cz, poolTileMat, { cast: false, walk: true });
      cylinder(0.58, 10.1, cx, 0.5, cz, wallMat);
      box(1.45, 0.24, 1.45, cx, 10.6, cz, copingMat);
      circles.push({ x: cx, z: cz, r: 1.05 });
    }
  }

  // Inner colonnade rising out of the pool
  for (const sx of [-1, 1]) {
    for (const cz of [-7.5, 0, 7.5]) {
      const cx = sx * 11.5;
      box(1.7, 0.36, 1.7, cx, -1.0, cz, poolTileMat, { cast: false });
      box(1.5, 0.3, 1.5, cx, -0.64, cz, poolTileMat, { cast: false });
      cylinder(0.5, 11.4, cx, -0.34, cz, wallMat);
      box(1.2, 0.2, 1.2, cx, 11.06, cz, copingMat);
      circles.push({ x: cx, z: cz, r: 0.94 });
    }
  }

  // South wall (solid, with glowing arched windows)
  wall(56.6, ATRIUM.height, ATRIUM.wall, 0, 20.3, wallMat);
  box(56.6, 0.1, 0.7, 0, 3.18, 20.18, copingMat);
  for (const wx of [-16, 0, 16]) {
    fakeArchWindow(wx, 3.55, 19.96, Math.PI, 4.0, 5.4);
  }
  collider(-28.3, 28.3, 19.95, 20.65);

  // North feature wall — central arch to the Long Hall, side alcoves
  buildArchWall({
    width: 56.4,
    height: ATRIUM.height,
    thickness: ATRIUM.wall,
    holes: [
      { cx: -16, width: 4.6, height: 6.2 },
      { cx: 0, width: 7.0, height: 8.0 },
      { cx: 16, width: 4.6, height: 6.2 },
    ],
    x: 0,
    z: -20.6,
  });
  const northSegments = [
    [-28.2, -18.3], [-13.7, -3.5], [3.5, 13.7], [18.3, 28.2],
  ];
  for (const [a, b] of northSegments) collider(a, b, -20.65, -19.95);

  // Side alcoves behind the north wall
  for (const cx of [-16, 16]) {
    slab(5.2, 3.6, cx, -21.4);
    wall(0.36, 6.5, 3.9, cx - 2.55, -21.4, plasterMat);
    wall(0.36, 6.5, 3.9, cx + 2.55, -21.4, plasterMat);
    wall(5.2, 6.5, 0.36, cx, -23.3, plasterMat);
    box(5.2, 0.4, 3.9, cx, 6.2, -21.4, plasterMat);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 5.4), hazeMat);
    glow.position.set(cx, 2.9, -23.1);
    add(glow);
    collider(cx - 2.75, cx + 2.75, -23.5, -23.05);
    collider(cx - 2.75, cx - 2.35, -23.4, -19.9);
    collider(cx + 2.35, cx + 2.75, -23.4, -19.9);
  }

  // East arch wall into the Deep End
  buildArchWall({
    width: 32,
    height: ATRIUM.height,
    thickness: ATRIUM.wall,
    holes: [{ cx: 0, width: 7.0, height: 8.0 }],
    x: 28.6,
    z: 0,
    rotY: -Math.PI / 2,
  });
  collider(27.95, 28.65, -16.2, -3.5);
  collider(27.95, 28.65, 3.5, 16.2);

  // West arch wall into the Mirror Gallery
  buildArchWall({
    width: 32,
    height: ATRIUM.height,
    thickness: ATRIUM.wall,
    holes: [
      { cx: -12, width: 5.2, height: 7.0 },
      { cx: 0, width: 5.2, height: 7.0 },
      { cx: 12, width: 5.2, height: 7.0 },
    ],
    x: -28.6,
    z: 0,
    rotY: Math.PI / 2,
  });
  const westSegments = [
    [-16.2, -14.6], [-9.4, -2.6], [2.6, 9.4], [14.6, 16.2],
  ];
  for (const [a, b] of westSegments) collider(-28.65, -27.95, a, b);

  // Frames around the shared openings
  box(8.1, 0.2, 0.7, 0, 8.0, -20.15, copingMat);
  box(8.1, 0.2, 0.7, 0, 8.0, 20.15, copingMat);
  box(0.7, 0.2, 8.1, 27.95, 8.0, 0, copingMat);
  box(0.7, 0.2, 8.1, -27.95, 8.0, 0, copingMat);

  // Ceiling with three long skylight strips
  const atriumCeilingY = ATRIUM.height;
  const skylights = [
    { x: -12, z: 0, w: 4.4, d: 28 },
    { x: 0, z: 0, w: 4.4, d: 28 },
    { x: 12, z: 0, w: 4.4, d: 28 },
  ];
  box(58.4, 0.6, 7.2, 0, atriumCeilingY - 0.6, 17.6, plasterMat);
  box(58.4, 0.6, 7.2, 0, atriumCeilingY - 0.6, -17.6, plasterMat);
  const xPanels = [[-29.2, -14.2], [-9.8, -2.2], [2.2, 9.8], [14.2, 29.2]];
  for (const [a, b] of xPanels) {
    box(b - a, 0.6, 28, (a + b) / 2, atriumCeilingY - 0.6, 0, plasterMat);
  }
  for (const sk of skylights) {
    box(0.16, 0.26, sk.d, sk.x - sk.w / 2, atriumCeilingY - 0.26, 0, metalMat);
    box(0.16, 0.26, sk.d, sk.x + sk.w / 2, atriumCeilingY - 0.26, 0, metalMat);
    for (let z = -sk.d / 2 + 2; z < sk.d / 2; z += 3.2) {
      box(sk.w, 0.18, 0.12, sk.x, atriumCeilingY - 0.23, z, metalMat);
    }
  }

  // Sky plane above everything
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(200, 180), skyMat);
  sky.name = 'sky';
  sky.rotation.x = Math.PI / 2;
  sky.position.set(0, 15.5, -18);
  add(sky);

  // Light shafts
  const sunPos = new THREE.Vector3(-70, 100, 48);
  const sunTarget = new THREE.Vector3(0, -2, -12);
  const sunDir = sunPos.clone().sub(sunTarget).normalize();
  const shaftDir = sunDir.clone().negate();

  const shaftMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(1.0, 0.93, 0.78) },
      uOpacity: { value: 0.022 },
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
  /* The Long Hall — north wing                                        */
  /* ---------------------------------------------------------------- */

  const HALL = { minX: -9, maxX: 9, minZ: -54, maxZ: -20, height: 8 };
  const hallPool = { minX: -7.8, maxX: 7.8, minZ: -50, maxZ: -25.7, floorY: -0.71 };

  // entry deck, side walkways, far deck, threshold
  slab(19.6, 4.2, 0, -22.0);
  slab(2.2, 25.4, -8.7, -37.85);
  slab(2.2, 25.4, 8.7, -37.85);
  slab(19.6, 5.2, 0, -52.4);

  // pool floor and edges
  box(hallPool.maxX - hallPool.minX + 0.7, 0.3, hallPool.maxZ - hallPool.minZ + 0.7,
    0, hallPool.floorY - 0.3, (hallPool.minZ + hallPool.maxZ) / 2,
    poolTileMat, { cast: false, walk: true });
  box(0.34, 0.75, 24.6, hallPool.minX - 0.17, hallPool.floorY, -37.85, poolTileMat, { cast: false });
  box(0.34, 0.75, 24.6, hallPool.maxX + 0.17, hallPool.floorY, -37.85, poolTileMat, { cast: false });
  box(16.3, 0.75, 0.34, 0, hallPool.floorY, hallPool.minZ - 0.17, poolTileMat, { cast: false });
  box(16.3, 0.75, 0.34, 0, hallPool.floorY, hallPool.maxZ + 0.17, poolTileMat, { cast: false });
  box(16.5, copingH, 0.55, 0, 0, hallPool.maxZ + 0.38, copingMat, { cast: false, walk: true });
  box(16.5, copingH, 0.55, 0, 0, hallPool.minZ - 0.38, copingMat, { cast: false, walk: true });

  // entry steps down to the shallow water
  box(6.8, 0.54, 0.6, 0, -0.72, -24.65, poolTileMat, { cast: false, walk: true });
  box(6.8, 0.30, 0.6, 0, -0.72, -25.15, poolTileMat, { cast: false, walk: true });
  box(6.8, 0.12, 0.6, 0, -0.72, -25.65, poolTileMat, { cast: false, walk: true });

  waterRegions.push({
    name: 'hall',
    minX: hallPool.minX,
    maxX: hallPool.maxX,
    minZ: hallPool.minZ,
    maxZ: hallPool.maxZ,
    depth: WATER_LEVEL - hallPool.floorY,
    floorY: hallPool.floorY,
  });

  // side walls
  for (const sx of [-1, 1]) {
    wall(0.6, HALL.height, 35.2, sx * 9.3, -37.1, wallMat);
    box(0.1, 0.1, 35.2, sx * 8.95, 2.7, -37.1, copingMat);
    collider(sx === -1 ? -9.65 : 8.95, sx === -1 ? -8.95 : 9.65, -54.8, -19.8);
  }

  // far wall + glowing arch
  wall(19.2, HALL.height, 0.6, 0, -54.3, plasterMat);
  collider(-9.8, 9.8, -54.65, -53.95);
  const endWindow = new THREE.Group();
  const endBacking = new THREE.Mesh(new THREE.ShapeGeometry(archShape(5.6, 5.9), 24), darkMat);
  endBacking.position.z = 0.012;
  endWindow.add(endBacking);
  const endGlow = new THREE.Mesh(new THREE.ShapeGeometry(archShape(5.2, 5.5), 24), hazeMat);
  endGlow.position.z = 0.05;
  endWindow.add(endGlow);
  for (const bx of [-1.9, 1.9]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 4.6, 0.06), darkMat);
    bar.position.set(bx, 2.3, 0.08);
    endWindow.add(bar);
  }
  endWindow.position.set(0, 0.7, -53.98);
  add(endWindow);

  // ceiling with central slot
  box(19.6, 0.5, 6.2, 0, 7.5, -22.7, plasterMat);
  box(19.6, 0.5, 4.8, 0, 7.5, -52.6, plasterMat);
  box(7.6, 0.5, 24.6, -5.8, 7.5, -38.0, plasterMat);
  box(7.6, 0.5, 24.6, 5.8, 7.5, -38.0, plasterMat);
  box(0.14, 0.24, 24.6, -2.2, 7.5, -38.0, metalMat);
  box(0.14, 0.24, 24.6, 2.2, 7.5, -38.0, metalMat);
  for (let z = -49.4; z <= -27; z += 3.1) box(4.4, 0.16, 0.1, 0, 7.52, z, metalMat);
  addShaft(-2.2, 2.2, -50, -26, 7.45);

  // square pillars standing in the shallow water
  for (const px of [-5.3, 5.3]) {
    for (const pz of [-28.6, -37.4, -46.2]) {
      box(0.74, 7.4, 0.74, px, -0.71, pz, wallMat);
      box(0.9, 0.16, 0.9, px, 6.6, pz, copingMat);
      circles.push({ x: px, z: pz, r: 0.62 });
    }
  }

  // benches on the dry entry
  makeBench(-6.7, -21.4, 0.08);
  makeBench(6.7, -21.4, -0.08);

  /* ---------------------------------------------------------------- */
  /* The Mirror Gallery — west wing                                    */
  /* ---------------------------------------------------------------- */

  const GAL = { minX: -56, maxX: -28, minZ: -16, maxZ: 16, height: 8 };
  const galPool = { minX: -49, maxX: -35, minZ: -10, maxZ: 10, floorY: -0.68 };

  // deck slabs (they overlap the shared wall and the outer wall)
  slab(8.1, 34.4, -53.05, 0);
  slab(8.3, 34.4, -30.85, 0);
  slab(14, 7.2, -42, 13.4);
  slab(14, 7.2, -42, -13.4);

  // pool
  box(14.7, 0.3, 20.7, -42, galPool.floorY - 0.3, 0, poolTileMat, { cast: false, walk: true });
  box(0.34, 0.72, 20.7, galPool.minX - 0.17, galPool.floorY, 0, poolTileMat, { cast: false });
  box(0.34, 0.72, 20.7, galPool.maxX + 0.17, galPool.floorY, 0, poolTileMat, { cast: false });
  box(14.7, 0.72, 0.34, -42, galPool.floorY, galPool.minZ - 0.17, poolTileMat, { cast: false });
  box(14.7, 0.72, 0.34, -42, galPool.floorY, galPool.maxZ + 0.17, poolTileMat, { cast: false });
  box(15.1, copingH, 0.55, -42, 0, 10.38, copingMat, { cast: false, walk: true });
  box(15.1, copingH, 0.55, -42, 0, -10.38, copingMat, { cast: false, walk: true });
  box(0.55, copingH, 21.1, -34.38, 0, 0, copingMat, { cast: false, walk: true });
  box(0.55, copingH, 21.1, -49.62, 0, 0, copingMat, { cast: false, walk: true });

  // low steps at the east side of the gallery pool
  box(0.7, 0.34, 5.2, -34.65, -0.68, 0, poolTileMat, { cast: false, walk: true });

  waterRegions.push({
    name: 'gallery',
    minX: galPool.minX,
    maxX: galPool.maxX,
    minZ: galPool.minZ,
    maxZ: galPool.maxZ,
    depth: WATER_LEVEL - galPool.floorY,
    floorY: galPool.floorY,
  });

  // outer walls
  wall(0.6, GAL.height, 34.4, -56.3, 0, plasterMat);
  collider(-56.65, -55.95, -17.2, 17.2);
  wall(28.4, GAL.height, 0.6, -42, 16.3, plasterMat);
  wall(28.4, GAL.height, 0.6, -42, -16.3, plasterMat);
  collider(-57.2, -27.8, 15.95, 16.65);
  collider(-57.2, -27.8, -16.65, -15.95);

  // windows on the outer wall
  for (const wz of [-9, 0, 9]) {
    fakeArchWindow(-55.96, 2.35, wz, Math.PI / 2, 3.2, 4.8);
  }
  fakeArchWindow(-42, 2.35, -15.96, 0, 3.2, 4.8);
  fakeArchWindow(-42, 2.35, 15.96, Math.PI, 3.2, 4.8);

  // columns rising out of the reflecting pool
  for (const cz of [-6.2, 6.2]) {
    box(1.6, 0.3, 1.6, -42, -0.68, cz, poolTileMat, { cast: false });
    box(1.6, 0.25, 1.6, -42, -0.38, cz, poolTileMat, { cast: false });
    cylinder(0.48, 7.3, -42, -0.13, cz, wallMat);
    box(1.2, 0.2, 1.2, -42, 7.17, cz, copingMat);
    circles.push({ x: -42, z: cz, r: 0.82 });
  }

  // ceiling with a central skylight
  box(10.2, 0.5, 34.4, -52.1, 7.5, 0, plasterMat);
  box(9.2, 0.5, 34.4, -32.4, 7.5, 0, plasterMat);
  box(10, 0.5, 12.2, -42, 7.5, 11.1, plasterMat);
  box(10, 0.5, 12.2, -42, 7.5, -11.1, plasterMat);
  box(0.16, 0.24, 12, -47, 7.52, 0, metalMat);
  box(0.16, 0.24, 12, -37, 7.52, 0, metalMat);
  for (let z = -4.8; z <= 5; z += 2.4) box(10, 0.16, 0.1, -42, 7.52, z, metalMat);
  addShaft(-47, -37, -5, 5, 7.45);

  makeBench(-52.8, 0, Math.PI / 2);
  makeBench(-31.2, 5.5, -Math.PI / 2);
  makeChair(-30.9, -6.2, -0.8);

  /* ---------------------------------------------------------------- */
  /* The Deep End — east wing                                          */
  /* ---------------------------------------------------------------- */

  const DEEP = { minX: 28, maxX: 56, minZ: -16, maxZ: 16, height: 9 };
  const deepPool = { minX: 34, maxX: 50, minZ: -11, maxZ: 11, floorY: -2.2 };

  // deck slabs
  slab(6.4, 34.4, 30.8, 0);
  slab(7.1, 34.4, 53.55, 0);
  slab(16, 6.2, 42, 13.9);
  slab(16, 6.2, 42, -13.9);

  // basin
  box(16.7, 0.3, 22.7, 42, deepPool.floorY - 0.3, 0, poolTileMat, { cast: false, walk: true });
  box(0.36, 2.22, 22.7, deepPool.minX - 0.18, deepPool.floorY, 0, poolTileMat, { cast: false });
  box(0.36, 2.22, 22.7, deepPool.maxX + 0.18, deepPool.floorY, 0, poolTileMat, { cast: false });
  box(16.7, 2.22, 0.36, 42, deepPool.floorY, deepPool.minZ - 0.18, poolTileMat, { cast: false });
  box(16.7, 2.22, 0.36, 42, deepPool.floorY, deepPool.maxZ + 0.18, poolTileMat, { cast: false });
  box(17.1, copingH, 0.58, 42, 0, 11.27, copingMat, { cast: false, walk: true });
  box(17.1, copingH, 0.58, 42, 0, -11.27, copingMat, { cast: false, walk: true });
  box(0.58, copingH, 22.9, 34.27, 0, 0, copingMat, { cast: false, walk: true });
  box(0.58, copingH, 22.9, 49.73, 0, 0, copingMat, { cast: false, walk: true });

  waterRegions.push({
    name: 'deep',
    minX: deepPool.minX,
    maxX: deepPool.maxX,
    minZ: deepPool.minZ,
    maxZ: deepPool.maxZ,
    depth: WATER_LEVEL - deepPool.floorY,
    floorY: deepPool.floorY,
  });

  // broad submerged steps on the west side
  for (let i = 0; i < 6; i++) {
    const top = -0.02 - 0.31 * (i + 1);
    box(0.52, top + 2.2, 6.2, 34.26 + i * 0.52, -2.2, 0, poolTileMat, { cast: false, walk: true });
  }

  // ladder on the east coping
  for (const rx of [49.55, 49.95]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.6, 10, 1), chromeMat);
    rail.position.set(rx, 0.55, 10.4);
    rail.castShadow = true;
    add(rail);
  }
  for (const ry of [0.12, 0.52, 0.94]) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.4, 10, 1), chromeMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(49.75, ry, 10.4);
    rung.castShadow = true;
    add(rung);
  }

  // outer walls
  wall(0.6, DEEP.height, 34.4, 56.3, 0, plasterMat);
  collider(55.95, 56.65, -17.2, 17.2);
  wall(28.4, DEEP.height, 0.6, 42, 16.3, plasterMat);
  wall(28.4, DEEP.height, 0.6, 42, -16.3, plasterMat);
  collider(27.8, 57.2, 15.95, 16.65);
  collider(27.8, 57.2, -16.65, -15.95);

  // windows
  fakeArchWindow(55.96, 2.5, -8, -Math.PI / 2, 3.4, 5.0);
  fakeArchWindow(55.96, 2.5, 8, -Math.PI / 2, 3.4, 5.0);
  fakeArchWindow(42, 2.5, -15.96, 0, 3.4, 5.0);
  fakeArchWindow(42, 2.5, 15.96, Math.PI, 3.4, 5.0);

  // columns rising from the deep water
  for (const cz of [-7.4, 7.4]) {
    box(1.6, 0.3, 1.6, 42, -2.2, cz, poolTileMat, { cast: false });
    box(1.6, 0.3, 1.6, 42, -1.9, cz, poolTileMat, { cast: false });
    cylinder(0.5, 8.7, 42, -1.6, cz, wallMat);
    box(1.25, 0.22, 1.25, 42, 7.1, cz, copingMat);
    circles.push({ x: 42, z: cz, r: 0.92 });
  }

  // ceiling with one big skylight
  box(10.2, 0.55, 34.4, 32.9, 8.45, 0, plasterMat);
  box(11.2, 0.55, 34.4, 51.6, 8.45, 0, plasterMat);
  box(8, 0.55, 9.2, 42, 8.45, -12.6, plasterMat);
  box(8, 0.55, 9.2, 42, 8.45, 12.6, plasterMat);
  box(0.16, 0.26, 16.2, 38, 8.48, 0, metalMat);
  box(0.16, 0.26, 16.2, 46, 8.48, 0, metalMat);
  for (let z = -7.6; z <= 8; z += 2.6) box(8, 0.18, 0.12, 42, 8.48, z, metalMat);
  addShaft(38, 46, -8, 8, 8.4);

  // dead hanging lamp in the far corner
  const lampWire = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.2, 6), darkMat);
  lampWire.position.set(54.4, 7.8, -13.6);
  add(lampWire);
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.24, 16, 1, true), darkMat);
  lampShade.position.set(54.4, 7.15, -13.6);
  add(lampShade);

  makeBench(54.6, 2.0, Math.PI / 2);
  makeChair(31.0, -13.4, 0.6);

  /* ---------------------------------------------------------------- */
  /* Base trim — covers every wall/floor junction                      */
  /* ---------------------------------------------------------------- */

  const skirt = (w, d, x, z) => box(w, 0.055, d, x, -0.008, z, skirtMat, { cast: false, receive: true });

  // Grand Pool — skirts stop at every opening
  skirt(56.4, 0.05, 0, 19.98);
  for (const [a, b] of [[-28.2, -18.3], [-13.7, -3.5], [3.5, 13.7], [18.3, 28.2]]) {
    skirt(b - a, 0.05, (a + b) / 2, -19.98);
  }
  for (const [a, b] of [[-16.2, -3.5], [3.5, 16.2]]) {
    skirt(0.05, b - a, 27.98, (a + b) / 2);
  }
  for (const [a, b] of [[-16.2, -14.55], [-9.45, -2.55], [2.55, 9.45], [14.55, 16.2]]) {
    skirt(0.05, b - a, -27.98, (a + b) / 2);
  }

  // Long Hall
  skirt(0.05, 34.4, 8.97, -37.0);
  skirt(0.05, 34.4, -8.97, -37.0);
  skirt(19.2, 0.05, 0, -53.97);

  // Mirror Gallery
  skirt(0.05, 31.8, -55.97, 0);
  skirt(28.0, 0.05, -42, 15.97);
  skirt(28.0, 0.05, -42, -15.97);

  // Deep End
  skirt(0.05, 31.8, 55.97, 0);
  skirt(28.0, 0.05, 42, 15.97);
  skirt(28.0, 0.05, 42, -15.97);

  // alcove walls
  for (const cx of [-16, 16]) {
    skirt(4.9, 0.045, cx, -23.1);
    skirt(0.045, 3.2, cx - 2.33, -21.4);
    skirt(0.045, 3.2, cx + 2.33, -21.4);
  }

  /* ---------------------------------------------------------------- */
  /* Props & life                                                      */
  /* ---------------------------------------------------------------- */

  makeChair(-20.4, 17.1, 0.85);
  makeChair(-19.7, 17.4, 1.15);
  makeBench(-24.8, -17.0, 0.1);

  // wall sign near the north doorway
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 0.85),
    new THREE.MeshStandardMaterial({ map: tex.sign, roughness: 0.6, metalness: 0.0 })
  );
  sign.position.set(-6.8, 2.35, -19.97);
  sign.rotation.z = -0.004;
  add(sign);

  // shimmering reflected light on the walls above the water
  {
    const causticMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.12 } },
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
          float c = clamp(caustic(vUv * vec2(2.8, 1.4), uTime * 0.55), 0.0, 4.0);
          float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          edge *= smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
          vec3 col = min(vec3(0.55, 0.88, 0.82) * (0.4 + c * 1.7), vec3(3.0));
          gl_FragColor = vec4(col, clamp(c * edge * uOpacity, 0.0, 0.35));
        }
      `,
    });
    timeUniforms.push(causticMat.uniforms.uTime);
    for (const spec of [
      { x: -14, y: 2.1, z: -19.92, w: 5.2, h: 3.4 },
      { x: 14, y: 2.1, z: -19.92, w: 5.2, h: 3.4 },
      { x: 55.92, y: 2.1, z: -8, w: 4.6, h: 3.4, rotY: -Math.PI / 2 },
      { x: -55.92, y: 2.1, z: 0, w: 4.6, h: 3.4, rotY: Math.PI / 2 },
    ]) {
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(spec.w, spec.h), causticMat);
      glow.name = 'wallcaustic';
      glow.position.set(spec.x, spec.y, spec.z);
      if (spec.rotY) glow.rotation.y = spec.rotY;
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
  makeFloat(8.6, 4.2, orangeMat, 0.5, 0.13);
  makeFloat(-10.4, -6.2, tealMat, 0.38, 0.095);
  makeFloat(-41.2, -4.0, orangeMat, 0.4, 0.1);
  makeFloat(44.5, 4.5, tealMat, 0.34, 0.085);

  // Ambient dust
  {
    const count = 720;
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const r = Math.random();
      if (r < 0.48) {
        pos[i * 3] = (Math.random() - 0.5) * 55;
        pos[i * 3 + 1] = Math.random() * 9.5;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 38;
      } else if (r < 0.68) {
        pos[i * 3] = (Math.random() - 0.5) * 17;
        pos[i * 3 + 1] = Math.random() * 6.6;
        pos[i * 3 + 2] = -20 - Math.random() * 33;
      } else if (r < 0.84) {
        pos[i * 3] = 29 + Math.random() * 26;
        pos[i * 3 + 1] = Math.random() * 8;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 31;
      } else {
        pos[i * 3] = -55 + Math.random() * 26;
        pos[i * 3 + 1] = Math.random() * 7.2;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 31;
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
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.left = -80;
  sun.shadow.camera.right = 80;
  sun.shadow.camera.top = 80;
  sun.shadow.camera.bottom = -80;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 210;
  sun.shadow.bias = -0.00018;
  sun.shadow.normalBias = 0.1;
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xd8ecff, 0.20);
  fill.position.set(34, 28, -44);
  scene.add(fill);

  // cool bounce off each body of water
  for (const [x, y, z, intensity, dist] of [
    [0, 1.1, 0, 3.0, 34],
    [-42, 1.0, 0, 2.2, 26],
    [42, 1.1, 0, 2.6, 30],
    [0, 0.5, -37, 1.8, 28],
  ]) {
    const bounce = new THREE.PointLight(0x9ad9cf, intensity, dist, 1.8);
    bounce.position.set(x, y, z);
    scene.add(bounce);
  }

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
    hazeMat.color.setRGB(
      1.08 + Math.sin(elapsed * 0.23) * 0.02,
      1.05 + Math.sin(elapsed * 0.19 + 1.2) * 0.02,
      0.94
    );
  };

  const zoneAt = (x, z) => {
    if (z < -20.2) return 'THE LONG HALL';
    if (x > 28.2) return 'THE DEEP END';
    if (x < -28.2) return 'THE MIRROR GALLERY';
    return 'THE GRAND POOL';
  };

  const sunPatches = [
    ...skylights.map((sk) => ({
      minX: sk.x - sk.w / 2, maxX: sk.x + sk.w / 2,
      minZ: -sk.d / 2, maxZ: sk.d / 2, y: atriumCeilingY,
    })),
    { minX: -2.2, maxX: 2.2, minZ: -50, maxZ: -26, y: 8 },
    { minX: 38, maxX: 46, minZ: -8, maxZ: 8, y: 9 },
    { minX: -47, maxX: -37, minZ: -5, maxZ: 5, y: 8 },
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
