import * as THREE from 'three';

// Shared palette: every object of one kind reuses the same material.
export const material = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
export const mats = {
  grass: material('#819c58'),
  ballast: material('#958c72'),
  tie: material('#655845'),
  rail: material('#b0b2a0', { metalness: 0.55 }),
  train: material('#d69553'),
  dark: material('#244b47'),
  window: material('#284c4b', { metalness: 0.35, roughness: 0.2 }),
  cream: material('#f5dfad'),
  gold: material('#ffd347', { metalness: 0.65, roughness: 0.25 }),
  red: material('#d76542'),
  mint: material('#73d7b2'),
  white: material('#fff0ca'),
  blue: material('#68bfcc'),
  purple: material('#ba88d4'),
  board: material('#f5c95e'),
  rock: material('#8e8c82', { flatShading: true }),
  moss: material('#6f8f45', { flatShading: true }),
};
