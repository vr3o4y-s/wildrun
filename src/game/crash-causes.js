// Results-screen icon, title and tip for each way a run can end.
export const CAUSES = {
  hurdle: ['↑', 'Tripped on a striped hurdle', 'Jump (↑ / W / swipe up) to clear low hurdles.'],
  rock: [
    '↑',
    'Crashed into a boulder',
    'Jump (↑ / W / swipe up) over mossy boulders, or switch lanes.',
  ],
  arch: [
    '↓',
    'Hit a green hanging barrier',
    'Slide (↓ / S / swipe down) to duck under hanging barriers.',
  ],
  train: [
    '⇆',
    'Ran into the front of a train',
    'Switch lanes, or run up a wooden ramp to ride on the roof.',
  ],
  'train-side': [
    '⇆',
    'Jumped into a train',
    'A jump is not high enough for a train. Use the ramp, or change lanes.',
  ],
  default: ['!', 'You crashed', 'Follow the line of coins — it always marks a clear lane.'],
};
