import './ui/hud.css';
import './ui/menu.css';
import { App } from './core/app';
import { Run } from './core/run';
import { SoundManager } from './core/sfx';
import type { PathCard, PathWorld } from './core/types';
import { DisplayManager } from './ui/display';
import { Hud } from './ui/hud';
import { Menu } from './ui/menu';
import { LivePreview } from './ui/livePreview';
import { installCreatorProfile } from './ui/creator';
import { installSoundToggles } from './ui/soundToggle';
import { WildWorld } from './paths/wild';
import { StreetWorld } from './paths/street';
import { StairWorld } from './paths/stair';

const host = document.getElementById('app') ?? document.body;
const display = new DisplayManager();
const sfx = new SoundManager();
const hud = new Hud();
const menu = new Menu();

const click = () => { void display.enterImmersive(); sfx.unlock(); sfx.play('ui_click', 0.45, 1, 0.05); };
installCreatorProfile(click);
installSoundToggles(sfx, click);
hud.setSound(sfx.enabled);

const app = new App(host, sfx, {
  onHud: t => hud.update(t),
  onFlash: a => hud.setFlash(a),
  onPause: p => hud.setPaused(p),
  onDeath: (reason, dist, isNew, best) => hud.showDeath(reason, dist, isNew, best),
});

function makeWorld(card: PathCard, run: Run = app.run, audio?: SoundManager): PathWorld {
  if (card.family === 'wild') return new WildWorld(run, audio);
  if (card.family === 'street') return new StreetWorld(run, audio);
  return new StairWorld(run, audio);
}

const preview = new LivePreview(app, (card, run) => makeWorld(card, run, undefined));

function launch(card: PathCard) {
  preview.stop();
  menu.hide();
  void display.enterImmersive();
  sfx.unlock();
  app.gl.toneMappingExposure = card.family === 'stair' ? 1.26 : 1.02;
  document.body.dataset.pathFamily = card.family;
  document.body.style.setProperty('--path-accent', card.accent);
  hud.setVisible(true);
  hud.setPaused(false);
  app.mount(makeWorld(card, app.run, sfx), card);
}

menu.onClick = click;
menu.onStart = launch;
hud.onHome = () => {
  app.unmount();
  hud.setVisible(false);
  delete document.body.dataset.pathFamily;
  menu.select();
  preview.start();
};
hud.onRetry = () => { void display.enterImmersive(); app.restart(); };
hud.onPause = () => { if (!app.run.paused) app.setPaused(true); else { void display.enterImmersive(); app.setPaused(false); } };
hud.onSound = () => { sfx.setEnabled(!sfx.enabled); hud.setSound(sfx.enabled); };

const liftMask = () => {
  const m = document.getElementById('boot-mask');
  if (!m) return;
  m.style.pointerEvents = 'none'; m.style.opacity = '0';
  setTimeout(() => m.remove(), 300);
};

menu.splash(() => { void display.enterImmersive(); menu.select(); preview.start(); });
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(liftMask, 120)));
