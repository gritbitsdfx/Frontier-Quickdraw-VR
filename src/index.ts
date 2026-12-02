import RAPIER from '@dimforge/rapier3d-simd-compat';
import * as xb from 'xrblocks';

import {FrontierShooterApp} from './game/FrontierShooterApp';

const options = new xb.Options();
options.enableVR();
options.enableControllers();
options.enableHands();
options.enableReticles();
options.controllers.visualizeRays = true;
options.reticles.defaultRenderDistance = 12;
options.physics.RAPIER = RAPIER;
options.setAppTitle('Frontier Quickdraw VR');
options.setAppDescription(
  'Wild West cowboy & bird VR shooter with physics bottles, TNT kegs, and canyon environments.'
);

document.addEventListener('DOMContentLoaded', () => {
  xb.add(new FrontierShooterApp());
  void xb.init(options);
});
