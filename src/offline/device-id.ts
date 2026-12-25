// DP Assistant — Identifiant aléatoire de l'appareil (aucune donnée
// personnelle) : le serveur distingue ainsi « ma propre écriture » de celle
// d'une autre tablette quand deux appareils suivent la même plongée.

import { STORAGE_KEYS } from '../api/storage-keys.ts';
import { randomUUID } from './uuid.ts';

let inMemory: string | null = null;

export function getDeviceId() {
  try {
    const known = localStorage.getItem(STORAGE_KEYS.DEVICE_ID);
    if (known) return known;
    const created = randomUUID();
    localStorage.setItem(STORAGE_KEYS.DEVICE_ID, created);
    return created;
  } catch {
    inMemory = inMemory || randomUUID();
    return inMemory;
  }
}
