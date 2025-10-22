import * as THREE from 'https://unpkg.com/three@0.156.1/build/three.module.js';
import { PointerLockControls } from 'https://unpkg.com/three@0.156.1/examples/jsm/controls/PointerLockControls.js';

const WORLD_SIZE = 180;
const BASE_ENEMY_COUNT = 8;
const MAX_ENEMIES = 16;
const PLAYER_HEIGHT = 1.68;
const MOVE_SPEED = 320;
const MAGAZINE_SIZE = 12;
const RESERVE_AMMO = 60;
const SHOOT_COOLDOWN = 180; // ms

const container = document.getElementById('game-container');
const overlay = document.getElementById('overlay');
const overlayTitle = overlay.querySelector('h1');
const overlayParagraph = overlay.querySelector('p');
const overlayList = overlay.querySelector('ul');
const startButton = document.getElementById('startButton');
const scoreEl = document.getElementById('score');
const ammoEl = document.getElementById('ammo');
const healthEl = document.getElementById('health');
const timerEl = document.getElementById('timer');
const notificationEl = document.getElementById('notification');

const defaultOverlayTitle = overlayTitle.textContent;
const defaultOverlayParagraph = overlayParagraph.textContent;
const defaultOverlayListHTML = overlayList.innerHTML;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b202f);
scene.fog = new THREE.Fog(0x1b202f, 80, 320);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.5, 600);
camera.position.y = PLAYER_HEIGHT;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
container.appendChild(renderer.domElement);

const controls = new PointerLockControls(camera, document.body);
scene.add(controls.getObject());

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2(0, 0);

const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
const moveState = {
  forward: false,
  backward: false,
  left: false,
  right: false,
};

const state = {
  hasStarted: false,
  gameActive: false,
  gamePaused: true,
  gameOver: false,
  score: 0,
  health: 100,
  ammoInMag: MAGAZINE_SIZE,
  ammoReserve: RESERVE_AMMO,
  isReloading: false,
  lastShotTime: 0,
  spawnAccumulator: 0,
  startTime: 0,
  timeBeforePause: 0,
};

let notificationTimeoutId = null;
const enemies = [];

initScene();
updateUI();
animate();

startButton.addEventListener('click', () => {
  if (state.gameOver || !state.hasStarted) {
    restoreOverlayDefaults();
    resetGame();
  }

  controls.lock();
});

controls.addEventListener('lock', () => {
  overlay.classList.remove('visible');
  state.gamePaused = false;
  state.gameActive = true;
  state.startTime = performance.now();
});

controls.addEventListener('unlock', () => {
  if (state.gameOver) {
    overlay.classList.add('visible');
    startButton.textContent = '重新开始';
    return;
  }

  if (state.gameActive) {
    state.timeBeforePause += (performance.now() - state.startTime) / 1000;
  }

  state.gameActive = false;
  state.gamePaused = true;
  updateUI();
  overlayParagraph.textContent = '游戏已暂停，点击按钮继续。';
  startButton.textContent = '继续游戏';
  overlay.classList.add('visible');
});

document.addEventListener('keydown', (event) => {
  switch (event.code) {
    case 'KeyW':
      moveState.forward = true;
      break;
    case 'KeyS':
      moveState.backward = true;
      break;
    case 'KeyA':
      moveState.left = true;
      break;
    case 'KeyD':
      moveState.right = true;
      break;
    case 'KeyR':
      if (!event.repeat) {
        reload();
      }
      break;
    default:
      break;
  }
});

document.addEventListener('keyup', (event) => {
  switch (event.code) {
    case 'KeyW':
      moveState.forward = false;
      break;
    case 'KeyS':
      moveState.backward = false;
      break;
    case 'KeyA':
      moveState.left = false;
      break;
    case 'KeyD':
      moveState.right = false;
      break;
    default:
      break;
  }
});

document.addEventListener('mousedown', (event) => {
  if (event.button === 0) {
    shoot();
  }
});

window.addEventListener('resize', onWindowResize);

function initScene() {
  const hemiLight = new THREE.HemisphereLight(0xc4d0ff, 0x0d111a, 0.65);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 0.6);
  dirLight.position.set(80, 120, 20);
  dirLight.castShadow = true;
  dirLight.shadow.camera.near = 0.1;
  dirLight.shadow.camera.far = 400;
  dirLight.shadow.camera.left = -200;
  dirLight.shadow.camera.right = 200;
  dirLight.shadow.camera.top = 200;
  dirLight.shadow.camera.bottom = -200;
  dirLight.shadow.mapSize.set(1024, 1024);
  scene.add(dirLight);

  const floorGeometry = new THREE.PlaneGeometry(WORLD_SIZE * 2, WORLD_SIZE * 2, 32, 32);
  const floorMaterial = new THREE.MeshStandardMaterial({
    color: 0x2d7a56,
    metalness: 0.15,
    roughness: 0.85,
  });
  const floor = new THREE.Mesh(floorGeometry, floorMaterial);
  floor.receiveShadow = true;
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const grid = new THREE.GridHelper(WORLD_SIZE * 2, 40, 0x4f6c8c, 0x3a445c);
  grid.position.y = 0.01;
  scene.add(grid);

  createObstacles();
}

function createObstacles() {
  const obstacleGeometry = new THREE.BoxGeometry(4, 6, 4);
  for (let i = 0; i < 18; i += 1) {
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(`hsl(${Math.random() * 360}, 45%, 45%)`),
      metalness: 0.2,
      roughness: 0.7,
    });
    const obstacle = new THREE.Mesh(obstacleGeometry, material);
    obstacle.castShadow = true;
    obstacle.receiveShadow = true;

    const x = THREE.MathUtils.randFloatSpread(WORLD_SIZE * 1.6);
    const z = THREE.MathUtils.randFloatSpread(WORLD_SIZE * 1.6);

    obstacle.position.set(x, 3, z);
    scene.add(obstacle);
  }
}

function resetGame() {
  removeAllEnemies();
  state.hasStarted = true;
  state.gameActive = false;
  state.gamePaused = true;
  state.gameOver = false;
  state.score = 0;
  state.health = 100;
  state.ammoInMag = MAGAZINE_SIZE;
  state.ammoReserve = RESERVE_AMMO;
  state.isReloading = false;
  state.lastShotTime = 0;
  state.spawnAccumulator = 0;
  state.startTime = performance.now();
  state.timeBeforePause = 0;

  for (let i = 0; i < BASE_ENEMY_COUNT; i += 1) {
    spawnEnemy();
  }

  updateUI();
}

function removeAllEnemies() {
  while (enemies.length) {
    const enemy = enemies.pop();
    scene.remove(enemy);
  }
}

function spawnEnemy() {
  if (enemies.length >= MAX_ENEMIES) {
    return;
  }

  const geometry = new THREE.BoxGeometry(1.2, 1.6, 1.2);
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(`hsl(${Math.random() * 360}, 55%, 55%)`),
    metalness: 0.1,
    roughness: 0.5,
    emissive: 0x111111,
  });
  const enemy = new THREE.Mesh(geometry, material);
  enemy.castShadow = true;
  enemy.receiveShadow = true;

  const playerPos = controls.getObject().position;
  let attempts = 0;
  let placed = false;

  while (!placed && attempts < 20) {
    const x = THREE.MathUtils.randFloatSpread(WORLD_SIZE * 1.6);
    const z = THREE.MathUtils.randFloatSpread(WORLD_SIZE * 1.6);
    const position = new THREE.Vector3(x, geometry.parameters.height / 2, z);

    if (position.distanceTo(playerPos) > 16) {
      enemy.position.copy(position);
      placed = true;
    }

    attempts += 1;
  }

  if (!placed) {
    enemy.position.set(
      THREE.MathUtils.randFloatSpread(WORLD_SIZE),
      geometry.parameters.height / 2,
      THREE.MathUtils.randFloatSpread(WORLD_SIZE)
    );
  }

  scene.add(enemy);
  enemies.push(enemy);
}

function shoot() {
  if (!state.gameActive || !controls.isLocked || state.isReloading) {
    return;
  }

  const now = performance.now();
  if (now - state.lastShotTime < SHOOT_COOLDOWN) {
    return;
  }

  if (state.ammoInMag <= 0) {
    showNotification('弹药耗尽，按 R 装填');
    state.lastShotTime = now;
    return;
  }

  state.ammoInMag -= 1;
  state.lastShotTime = now;
  updateUI();

  raycaster.setFromCamera(pointer, camera);
  const intersections = raycaster.intersectObjects(enemies, false);

  if (intersections.length > 0) {
    const hit = intersections[0].object;
    const index = enemies.indexOf(hit);

    if (index > -1) {
      scene.remove(hit);
      enemies.splice(index, 1);
      state.score += 1;
      showNotification('命中！ +1 分', 1200);
      // Respawn a new enemy after a short delay
      setTimeout(() => {
        spawnEnemy();
      }, 800);
    }
  }
}

function reload() {
  if (!state.hasStarted || state.gameOver || state.isReloading) {
    return;
  }

  if (state.ammoInMag >= MAGAZINE_SIZE) {
    showNotification('弹夹已满');
    return;
  }

  if (state.ammoReserve <= 0) {
    showNotification('没有备用弹药');
    return;
  }

  state.isReloading = true;
  showNotification('装填中...', 800);

  setTimeout(() => {
    const needed = MAGAZINE_SIZE - state.ammoInMag;
    const rounds = Math.min(needed, state.ammoReserve);
    state.ammoReserve -= rounds;
    state.ammoInMag += rounds;
    state.isReloading = false;
    updateUI();
  }, 800);
}

function endGame(message) {
  if (state.gameOver) {
    return;
  }

  state.timeBeforePause += (performance.now() - state.startTime) / 1000;
  state.gameOver = true;
  state.gameActive = false;
  state.gamePaused = false;

  controls.unlock();
  updateUI();

  overlay.classList.add('visible');
  overlayTitle.textContent = '游戏结束';
  overlayParagraph.textContent = message;
  overlayList.innerHTML = `
    <li>击杀数：${state.score}</li>
    <li>生存时间：${formatTime(state.timeBeforePause)}</li>
    <li>剩余弹药：${state.ammoInMag} / ${state.ammoReserve}</li>
  `;
  startButton.textContent = '重新开始';
}

function showNotification(text, duration = 1500) {
  if (!text) return;

  notificationEl.textContent = text;
  notificationEl.classList.add('show');

  if (notificationTimeoutId) {
    clearTimeout(notificationTimeoutId);
  }

  notificationTimeoutId = setTimeout(() => {
    notificationEl.classList.remove('show');
  }, duration);
}

function updateUI() {
  scoreEl.textContent = state.score.toString();
  ammoEl.textContent = `${state.ammoInMag} / ${state.ammoReserve}`;
  healthEl.textContent = Math.max(0, Math.round(state.health)).toString();

  const elapsed = state.gameActive
    ? state.timeBeforePause + (performance.now() - state.startTime) / 1000
    : state.timeBeforePause;
  timerEl.textContent = formatTime(elapsed);
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(total / 60)).padStart(2, '0');
  const secs = String(total % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function restoreOverlayDefaults() {
  overlayTitle.textContent = defaultOverlayTitle;
  overlayParagraph.textContent = defaultOverlayParagraph;
  overlayList.innerHTML = defaultOverlayListHTML;
  startButton.textContent = '开始游戏';
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();

  if (state.gameActive) {
    updateMovement(delta);
    updateEnemies(delta);
    updateUI();
  }

  renderer.render(scene, camera);
}

function updateMovement(delta) {
  velocity.x -= velocity.x * 8 * delta;
  velocity.z -= velocity.z * 8 * delta;

  direction.z = Number(moveState.forward) - Number(moveState.backward);
  direction.x = Number(moveState.right) - Number(moveState.left);
  direction.normalize();

  if (moveState.forward || moveState.backward) velocity.z -= direction.z * MOVE_SPEED * delta;
  if (moveState.left || moveState.right) velocity.x -= direction.x * MOVE_SPEED * delta;

  controls.moveRight(-velocity.x * delta);
  controls.moveForward(-velocity.z * delta);

  const playerObject = controls.getObject();
  playerObject.position.y = PLAYER_HEIGHT;
  playerObject.position.x = THREE.MathUtils.clamp(playerObject.position.x, -WORLD_SIZE, WORLD_SIZE);
  playerObject.position.z = THREE.MathUtils.clamp(playerObject.position.z, -WORLD_SIZE, WORLD_SIZE);
}

function updateEnemies(delta) {
  const playerPos = controls.getObject().position;

  enemies.forEach((enemy) => {
    enemy.rotation.y += delta * 1.2;
    const dist = enemy.position.distanceTo(playerPos);

    if (dist < 6) {
      state.health -= 12 * delta;
      if (state.health <= 0) {
        state.health = 0;
        updateUI();
        endGame('你被敌人击倒了！');
      }
    }
  });

  state.spawnAccumulator += delta;
  if (state.spawnAccumulator > 4 && enemies.length < MAX_ENEMIES) {
    spawnEnemy();
    state.spawnAccumulator = 0;
  }
}
