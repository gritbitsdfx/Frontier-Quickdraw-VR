import * as xb from 'xrblocks';

import {MAX_CHAMBERS} from '../constants';
import type {EnvironmentId, GamePhase} from '../types';

export interface FrontierHUDCallbacks {
  onStartOrRestart: () => void;
  onReload: () => void;
  onResetProps: () => void;
  onToggleMute: () => void;
  onSelectEnvironment: (envId: EnvironmentId) => void;
}

/**
 * Spatial world-space saloon scoreboard & control panel built with XR Blocks UI.
 */
export class FrontierHUD {
  readonly card: xb.UICard;
  private scoreText: xb.UIText;
  private bestText: xb.UIText;
  private comboText: xb.UIText;
  private timerText: xb.UIText;
  private statusText: xb.UIText;
  private ammoText: xb.UIText;
  private startButton: xb.UIButton;
  private reloadButton: xb.UIButton;
  private muteButton: xb.UIButton;
  private envButtons: Record<EnvironmentId, xb.UIButton>;

  private lastAmmo = -1;
  private lastReloading = false;
  private lastTimeStr = '';
  private lastComboStr = '';

  constructor(callbacks: FrontierHUDCallbacks) {
    this.scoreText = new xb.UIText({
      text: '0',
      style: {fontSize: 24, fontWeight: 'bold', color: '#ffd875'},
    });
    this.bestText = new xb.UIText({
      text: '0',
      style: {fontSize: 20, fontWeight: 'bold', color: '#e1e2e8'},
    });
    this.comboText = new xb.UIText({
      text: 'x1',
      style: {fontSize: 22, fontWeight: 'bold', color: '#ff8a4c'},
    });
    this.timerText = new xb.UIText({
      text: '60s',
      style: {fontSize: 24, fontWeight: 'bold', color: '#8de4ff'},
    });

    this.statusText = new xb.UIText({
      text: 'Aim & click/pinch to shoot! Hit Start Round for 60s arcade.',
      style: {
        width: '100%',
        fontSize: 15,
        lineHeight: 1.35,
        textAlign: 'center',
        color: '#f2e3c6',
        padding: 10,
        borderRadius: 12,
        backgroundColor: 'rgba(20, 14, 10, 0.55)',
      },
    });

    this.ammoText = new xb.UIText({
      text: 'Cylinder: ● ● ● ● ● ●',
      style: {fontSize: 17, fontWeight: 'bold', color: '#ffd875'},
    });

    this.reloadButton = new xb.UIButton({
      label: 'Reload (R)',
      icon: 'refresh',
      style: {minWidth: 145},
      onClick: () => callbacks.onReload(),
    });

    this.startButton = new xb.UIButton({
      label: 'Start Round',
      icon: 'play_arrow',
      style: {flexGrow: 1, flexBasis: 0},
      onClick: () => callbacks.onStartOrRestart(),
    });

    const resetPropsButton = new xb.UIButton({
      label: 'Reset Props',
      icon: 'inventory_2',
      style: {
        flexGrow: 1,
        flexBasis: 0,
        backgroundColor: 'rgba(225, 226, 232, 0.08)',
        color: '#e1e2e8',
        ':hover': {backgroundColor: 'rgba(225, 226, 232, 0.16)'},
      },
      onClick: () => callbacks.onResetProps(),
    });

    this.muteButton = new xb.UIButton({
      label: 'Audio On',
      icon: 'volume_up',
      style: {
        flexGrow: 1,
        flexBasis: 0,
        backgroundColor: 'rgba(225, 226, 232, 0.08)',
        color: '#e1e2e8',
        ':hover': {backgroundColor: 'rgba(225, 226, 232, 0.16)'},
      },
      onClick: () => callbacks.onToggleMute(),
    });

    const makeEnvBtn = (id: EnvironmentId, label: string) =>
      new xb.UIButton({
        label,
        style: {
          flexGrow: 1,
          flexBasis: 0,
          backgroundColor: 'rgba(225, 226, 232, 0.08)',
          color: '#e1e2e8',
          ':hover': {backgroundColor: 'rgba(225, 226, 232, 0.16)'},
        },
        onClick: () => callbacks.onSelectEnvironment(id),
      });

    this.envButtons = {
      noon: makeEnvBtn('noon', 'Noon'),
      sunset: makeEnvBtn('sunset', 'Sunset'),
      starlit: makeEnvBtn('starlit', 'Starlit'),
    };

    const makeStatBox = (title: string, valueNode: xb.UIText) =>
      new xb.UIPanel({
        style: {
          flexGrow: 1,
          flexBasis: 0,
          flexDirection: 'column',
          alignItems: 'center',
          gap: 2,
          padding: 8,
          borderRadius: 12,
          backgroundColor: 'rgba(225, 226, 232, 0.05)',
        },
        children: [
          new xb.UIText({
            text: title,
            style: {fontSize: 12, color: '#b8b2a6'},
          }),
          valueNode,
        ],
      });

    this.card = new xb.UICard({
      size: {width: 0.7, height: 'auto'},
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 12,
        padding: 18,
      },
      children: [
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
          },
          children: [
            new xb.UIText({
              text: 'FRONTIER QUICKDRAW',
              style: {fontSize: 24, fontWeight: 'bold', color: '#ffe5a3'},
            }),
            new xb.UIText({
              text: 'Birds • Outlaws • Physics Range (Drag edge to move)',
              style: {fontSize: 13, color: '#c4bfb4', textAlign: 'center'},
            }),
          ],
        }),
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 8},
          children: [
            makeStatBox('SCORE', this.scoreText),
            makeStatBox('COMBO', this.comboText),
            makeStatBox('TIME', this.timerText),
            makeStatBox('BEST', this.bestText),
          ],
        }),
        this.statusText,
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: 8,
            borderRadius: 12,
            backgroundColor: 'rgba(225, 226, 232, 0.04)',
          },
          children: [this.ammoText, this.reloadButton],
        }),
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 8},
          children: [this.startButton, resetPropsButton, this.muteButton],
        }),
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'column',
            gap: 6,
          },
          children: [
            new xb.UIText({
              text: 'VR ENVIRONMENT',
              style: {fontSize: 12, color: '#b8b2a6', textAlign: 'center'},
            }),
            new xb.UIPanel({
              style: {width: '100%', flexDirection: 'row', gap: 8},
              children: [
                this.envButtons.noon,
                this.envButtons.sunset,
                this.envButtons.starlit,
              ],
            }),
          ],
        }),
        new xb.UIExitButton(),
      ],
    });

    this.card.name = 'FrontierHUD';
    this.card.position.set(-0.98, 1.82, -1.65);
    this.card.rotation.y = 0.36;
    this.setActiveEnvironment('noon');
    this.setAmmo(MAX_CHAMBERS, false);
  }

  setScore(score: number, best: number) {
    this.scoreText.text = `${score}`;
    this.bestText.text = `${best}`;
  }

  setCombo(combo: number) {
    const str = `x${combo}`;
    if (str === this.lastComboStr) return;
    this.lastComboStr = str;
    this.comboText.text = str;
    this.comboText.style.color =
      combo >= 4 ? '#ff5e42' : combo >= 2 ? '#ffaa44' : '#c8c4bc';
  }

  setTimeRemaining(seconds: number) {
    const clamped = Math.max(0, Math.ceil(seconds));
    const str = `${clamped}s`;
    if (str === this.lastTimeStr) return;
    this.lastTimeStr = str;
    this.timerText.text = str;
    this.timerText.style.color = clamped <= 10 ? '#ff6961' : '#8de4ff';
  }

  setPhase(phase: GamePhase) {
    if (phase === 'playing') {
      this.startButton.label = 'Restart';
      this.startButton.icon = 'replay';
    } else if (phase === 'gameover') {
      this.startButton.label = 'Play Again';
      this.startButton.icon = 'play_arrow';
    } else {
      this.startButton.label = 'Start Round';
      this.startButton.icon = 'play_arrow';
    }
  }

  setStatus(message: string) {
    this.statusText.text = message;
  }

  setAmmo(ammo: number, reloading: boolean) {
    if (ammo === this.lastAmmo && reloading === this.lastReloading) return;
    this.lastAmmo = ammo;
    this.lastReloading = reloading;

    if (reloading) {
      this.ammoText.text = 'Cylinder: Reloading…';
      this.reloadButton.disabled = true;
      return;
    }

    const chambers: string[] = [];
    for (let i = 0; i < MAX_CHAMBERS; i++) {
      chambers.push(i < ammo ? '●' : '○');
    }
    this.ammoText.text = `Cylinder: ${chambers.join(' ')}`;
    this.reloadButton.disabled = ammo === MAX_CHAMBERS;
  }

  setMuted(muted: boolean) {
    this.muteButton.label = muted ? 'Muted' : 'Audio On';
    this.muteButton.icon = muted ? 'volume_off' : 'volume_up';
  }

  setActiveEnvironment(activeId: EnvironmentId) {
    (Object.keys(this.envButtons) as EnvironmentId[]).forEach((id) => {
      const btn = this.envButtons[id];
      const isActive = id === activeId;
      btn.style.backgroundColor = isActive
        ? 'rgba(217, 155, 58, 0.85)'
        : 'rgba(225, 226, 232, 0.08)';
      btn.style.color = isActive ? '#1b130c' : '#e1e2e8';
    });
  }
}
