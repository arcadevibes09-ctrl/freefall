import './ui/style.css';
import './ui/style-menu.css';
import { SoundManager } from './audio/SoundManager';
import { DisplayManager } from './ui/DisplayManager';
import { Hud } from './ui/Hud';
import { Menu } from './ui/Menu';
import { installCreatorProfile } from './ui/CreatorProfile';
import type { PathCard, PathSession } from './paths/catalog';
import { mountWildPath } from './paths/wild/adapter';
import { mountStairPath } from './paths/stair/adapter';
import { mountStreetPath } from './paths/street/adapter';

const host = document.getElementById('app') ?? document.body;
const display = new DisplayManager();
const sounds = new SoundManager();
const hud = new Hud();
const menu = new Menu();
installCreatorProfile(() => { sounds.unlock(); sounds.play('ui_click', 0.45, 1.0, 0.05); });

let active: PathSession | null = null;
let paused = false;

hud.setSoundState(sounds.enabled);

function unmountActive() {
  if (active) {
    active.dispose();
    active = null;
  }
  paused = false;
  hud.setVisible(false);
  delete document.body.dataset.pathFamily;
}

function launchCard(card: PathCard) {
  unmountActive();
  void display.enterImmersive();
  sounds.unlock();
  document.body.dataset.pathFamily = card.family;
  document.body.style.setProperty('--path-accent', card.accent);
  hud.setVisible(true);
  hud.setPaused(false);

  if (card.family === 'wild') {
    active = mountWildPath(host, card, hud, sounds);
  } else if (card.family === 'stair') {
    active = mountStairPath(host, card, hud, sounds);
  } else {
    active = mountStreetPath(host, card, hud, sounds);
  }
  active.start();
}

menu.onClickSfx = () => {
  void display.enterImmersive();
  sounds.unlock();
  sounds.play('ui_click', 0.45, 1.0, 0.05);
};
menu.onStart = card => launchCard(card);

hud.onHome = () => {
  unmountActive();
  menu.select(true);
};
hud.onRetry = () => {
  void display.enterImmersive();
  paused = false;
  hud.setPaused(false);
  active?.restart();
};
hud.onPauseToggle = () => {
  if (!active) return;
  paused = !paused;
  if (!paused) void display.enterImmersive();
  active.setPaused(paused);
};
hud.onSoundToggle = () => {
  sounds.setEnabled(!sounds.enabled);
  hud.setSoundState(sounds.enabled);
};

function revealBootMask() {
  const mask = document.getElementById('boot-mask');
  if (!mask) return;
  mask.style.pointerEvents = 'none';
  mask.style.opacity = '0';
  window.setTimeout(() => mask.remove(), 320);
}

function startAfterLayoutSettles() {
  let started = false;
  let settleTimer = 0;
  const hardCap = window.setTimeout(() => launch(), 900);

  const launch = () => {
    if (started) return;
    started = true;
    window.clearTimeout(settleTimer);
    window.clearTimeout(hardCap);
    window.removeEventListener('resize', onResize);

    // Force final fullscreen dimensions before mounting the splash & 3D scene
    window.dispatchEvent(new Event('resize'));
    menu.splash(() => {
      void display.enterImmersive();
      menu.select(true);
    });

    // Wait 2 painted frames at fullscreen size, then smoothly lift the black veil
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
        window.setTimeout(revealBootMask, 140);
      });
    });
  };

  const onResize = () => {
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(launch, 200);
  };

  window.addEventListener('resize', onResize);
  settleTimer = window.setTimeout(launch, 420);
}

if (document.readyState === 'complete') {
  startAfterLayoutSettles();
} else {
  window.addEventListener('load', startAfterLayoutSettles, { once: true });
}
