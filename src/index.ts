import { CyberAudioEngine } from './audio';
import { CyberArenaScene } from './scene/CyberArenaScene';
import { ArenaStore } from './store';
import { ArenaHUD } from './ui/ArenaHUD';

document.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('root');
  if (!root) return;

  const store = new ArenaStore();
  const audio = new CyberAudioEngine();

  let arenaScene!: CyberArenaScene;

  const hud = new ArenaHUD(root, store, {
    onVersusCupAction: (result, cupIndex) => {
      if (result === 'hit') {
        arenaScene.triggerVersusScoreFX(cupIndex, 'hit');
      } else {
        arenaScene.triggerVersusMissFX(cupIndex);
      }
    },
    onVersusPointAwarded: (player, cupIndex) => {
      arenaScene.triggerVersusScoreFX(cupIndex, player);
    },
  });

  arenaScene = new CyberArenaScene(hud.getStageMount(), {
    onCupClicked: (cupIndex) => {
      const state = store.getState();
      if (state.mode === 'versus') {
        const result = store.handleVersusCupHit(cupIndex);
        if (result === 'hit') {
          arenaScene.triggerVersusScoreFX(cupIndex, 'hit');
        } else if (result === 'miss') {
          arenaScene.triggerVersusMissFX(cupIndex);
        }
        return;
      }
      store.toggleCup(cupIndex);
    },
    onWebGLContextChanged: (lost) => {
      hud.setWebGLContextLost(lost);
    },
  });

  const unsubState = store.subscribe((state) => {
    audio.setEnabled(state.soundEnabled);
    const locked =
      state.mode === 'solo'
        ? state.timerStatus === 'finished'
        : state.versus.phase !== 'active';
    arenaScene.setInteractionLocked(locked);
    arenaScene.syncVersusState(
      state.mode,
      state.versus.phase,
      state.versus.targetCupIndex,
      state.versus.roundMisses,
      state.versus.lastRoundResult?.winner ?? null,
      state.draftCupStates,
    );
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
    else if (cue === 'targetReveal') audio.playTargetReveal();
    else if (cue === 'versusPoint1') audio.playVersusPoint(1);
    else if (cue === 'versusPoint2') audio.playVersusPoint(2);
    else if (cue === 'versusMiss') audio.playMissBuzz();
    else if (cue === 'matchVictory') audio.playMatchVictory();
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
