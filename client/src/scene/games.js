// The board-games corner: a chess table for two (3D pieces: "Chess pieces" by Clint
// Bellanger, CC0) and a ludo table for four. Boards are drawn onto the table tops and
// follow the server's game state, so anyone walking past can watch.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GAME_TABLES, SEATS } from '../../../shared/config.js';
import { newChess } from '../../../shared/chess.js';
import { newLudo } from '../../../shared/ludo.js';
import { drawChess, drawLudo } from '../games/draw.js';
import { assetUrl } from '../api.js';

const TABLE_H = 0.74;
const PIECE_SCALE = 0.13; // model king is ~0.66 tall -> ~8.5 cm
const PIECES = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king'];
const LETTER = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };

const PX = { chess: 512, ludo: 600 }; // board textures: 8 x 64 px and 15 x 40 px squares

export function buildGames(group, colliders) {
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.6 });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x3e2a1d, roughness: 0.7 });
  const cushion = new THREE.MeshStandardMaterial({ color: 0x2f5560, roughness: 0.85 });
  const add = (m, parent = group) => { m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  const box = (w, h, d, mat, x, y, z, parent) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return add(m, parent); };

  const boards = {};
  for (const [game, t] of Object.entries(GAME_TABLES)) {
    const g = new THREE.Group(); g.position.set(t.x, 0, t.z); g.userData.interact = `game:${game}`; group.add(g);
    const s = t.size;
    box(s + 0.12, 0.05, s + 0.12, wood, 0, TABLE_H - 0.025, 0, g);                // top
    box(s, 0.08, s, darkWood, 0, TABLE_H - 0.09, 0, g);                            // apron
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) box(0.06, TABLE_H - 0.05, 0.06, darkWood, dx * (s / 2 - 0.05), (TABLE_H - 0.05) / 2, dz * (s / 2 - 0.05), g);
    colliders.push([t.x - s / 2 - 0.08, t.z - s / 2 - 0.08, t.x + s / 2 + 0.08, t.z + s / 2 + 0.08, 0.76]);
    // the board: a canvas texture on the table top
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = PX[game]; // a whole number of pixels per square
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const bs = game === 'chess' ? 0.56 : 0.78;
    const geo = new THREE.PlaneGeometry(bs, bs).rotateX(-Math.PI / 2);
    const top = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }));
    top.position.y = TABLE_H + 0.012; // above the board frame if (game === 'chess') top.rotation.y = -Math.PI / 2; // rank 1 towards White (-x)
    top.receiveShadow = true; g.add(top);
    if (game === 'chess') box(bs + 0.04, 0.012, bs + 0.04, darkWood, 0, TABLE_H + 0.005, 0, g); // board frame (top at +1.1 cm)
    boards[game] = { canvas, tex, g, size: bs };
  }
  // chairs
  for (const seat of SEATS.filter((s) => s.game)) {
    const c = new THREE.Group(); c.position.set(seat.x, 0, seat.z); c.rotation.y = seat.yaw; group.add(c);
    box(0.44, 0.05, 0.42, wood, 0, 0.43, 0, c);
    box(0.44, 0.04, 0.4, cushion, 0, 0.47, 0, c);
    box(0.44, 0.5, 0.05, wood, 0, 0.7, -0.21, c);
    for (const dx of [-0.19, 0.19]) for (const dz of [-0.18, 0.18]) box(0.04, 0.43, 0.04, darkWood, dx, 0.215, dz, c);
  }

  // ---- chess pieces (3D, from the model)
  const proto = {};
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xefe6d2, roughness: 0.45, flatShading: true });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: 0.45, flatShading: true });
  const pieceGroup = new THREE.Group(); boards.chess.g.add(pieceGroup);
  let chessState = newChess(), ludoState = newLudo();
  new GLTFLoader().loadAsync(assetUrl('models/chess/chess_set.glb')).then((gltf) => {
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const name = PIECES.find((n) => o.name.toLowerCase().startsWith(n));
      if (name) proto[name] = o.geometry;
    });
    placePieces();
  }).catch((e) => console.warn('Chess pieces unavailable; the board still shows the game.', e));

  function placePieces() {
    pieceGroup.clear();
    const bs = boards.chess.size, c = bs / 8;
    const haveModels = Object.keys(proto).length >= 6;
    drawBoard('chess');
    if (!haveModels) return;
    chessState.board.forEach((p, sq) => {
      if (!p) return;
      const geo = proto[LETTER[p.toUpperCase()]];
      const white = p === p.toUpperCase();
      const m = new THREE.Mesh(geo, white ? whiteMat : blackMat);
      const f = sq % 8, r = Math.floor(sq / 8);
      m.position.set((r - 3.5) * c, TABLE_H + 0.013, (f - 3.5) * c);
      m.scale.setScalar(PIECE_SCALE);
      m.rotation.y = white ? -Math.PI / 2 : Math.PI / 2; // knights face the other side
      m.castShadow = true; m.receiveShadow = true;
      pieceGroup.add(m);
    });
  }
  function drawBoard(game) {
    const b = boards[game], g = b.canvas.getContext('2d');
    if (game === 'chess') drawChess(g, PX.chess, chessState, { pieces: false, labels: true });
    else drawLudo(g, PX.ludo, ludoState);
    b.tex.needsUpdate = true;
  }

  drawBoard('chess'); drawBoard('ludo');
  return {
    setState(game, st) {
      if (game === 'chess') { chessState = st; placePieces(); }
      else { ludoState = st; drawBoard('ludo'); }
    },
    state: (game) => (game === 'chess' ? chessState : ludoState),
    _proto: proto,
  };
}
