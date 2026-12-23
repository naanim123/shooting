import { CyberAudioEngine } from './audio';
import { CyberArenaScene } from './scene/CyberArenaScene';
import { ArenaStore } from './store';
import { ArenaHUD } from './ui/ArenaHUD';

document.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('root');
  if (!root) return;

  const store = new ArenaStore();
  const audio = new CyberAudioEngine();
  const hud = new ArenaHUD(root, store);

  const arenaScene = new CyberArenaScene(hud.getStageMount(), {
    onCupClicked: (cupIndex) => {
      store.toggleCup(cupIndex);
    },
    onWebGLContextChanged: (lost) => {
      hud.setWebGLContextLost(lost);
    },
  });

  const unsubState = store.subscribe((state) => {
    audio.setEnabled(state.soundEnabled);
    arenaScene.setInteractionLocked(state.timerStatus === 'finished');
    hud.render(state);
  });

  const unsubCup = store.onCupChange((evt) => {
    const state = store.getState();
    arenaScene.syncCupStates(state.draftCupStates, evt.index);

    if (evt.source === 'arrow' || evt.source === 'cup3d') {
      if (evt.knocked) {
        audio.playCupKnock(evt.index);
      } else {
        audio.playCupRestore();
      }
    }
  });

  const unsubAudio = store.onAudioCue((cue) => {
    if (cue === 'start') audio.playStartBeep();
    else if (cue === 'tickWarning') audio.playTickWarning();
    else if (cue === 'finish') audio.playFinishBuzzer();
    else if (cue === 'rankUp') audio.playRankUp();
  });

  // Initial sync of 3D stage
  arenaScene.syncCupStates(store.getState().draftCupStates, -1);

  window.addEventListener('beforeunload', () => {
    unsubState();
    unsubCup();
    unsubAudio();
    hud.dispose();
    arenaScene.dispose();
    audio.dispose();
    store.dispose();
  });
});
