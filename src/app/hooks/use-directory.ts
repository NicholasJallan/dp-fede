// DP Assistant — Annuaire plongeurs + sites du club courant.
// Chargement initial avec repli sur le pré-cache localStorage (hors-ligne),
// puis rafraîchissement explicite à l'ouverture d'une plongée. Au changement
// de club (dp:clubChanged), les listes de l'ancien club sont vidées puis
// rechargées : jamais l'annuaire d'un club affiché dans un autre.

import { errorMessage } from '../../api/errors.ts';
import type { User } from '../../api/types.ts';
import type { Dispatch, SetStateAction } from 'react';
import { useState, useEffect, useCallback } from 'react';
import { api } from '../../api/api.ts';
import { STORAGE_KEYS } from '../../api/storage-keys.ts';

type MaybeUser = User | null | undefined;

/** Annuaire et sites du club courant, partagés par les écrans. */
export type Directory = ReturnType<typeof useDirectory>;

function readCachedList<Row>(key: string, label: string): Row[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const { list } = JSON.parse(raw);
      if (Array.isArray(list)) return list;
    }
  } catch (err) {
    console.warn(`[DP] cache ${label} illisible :`, errorMessage(err));
  }
  return null;
}

// Charge une liste une seule fois par utilisateur ; en cas d'échec réseau,
// utilise le pré-cache localStorage s'il existe.
function useCachedList<Row>(
  user: MaybeUser,
  fetchList: () => Promise<Row[]>,
  cacheKey: string,
  label: string,
): [Row[], Dispatch<SetStateAction<Row[]>>, boolean] {
  const [list, setList] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!user || loaded) return;
    fetchList()
      .then((l) => {
        setList(l);
        setLoaded(true);
      })
      .catch(() => {
        const cached = readCachedList<Row>(cacheKey, label);
        if (cached) setList(cached);
        setLoaded(true);
      });
  }, [user, loaded, fetchList, cacheKey, label]);
  return [list, setList, loaded];
}

const listDivers = () => api.divers.list();
const listSites = () => api.sites.list();

export function useDirectory(user: MaybeUser) {
  const [divers, setDivers, diversLoaded] = useCachedList(
    user,
    listDivers,
    STORAGE_KEYS?.CACHE_DIVERS || 'dp-cache-divers',
    'annuaire',
  );
  const [sites, setSites, sitesLoaded] = useCachedList(
    user,
    listSites,
    STORAGE_KEYS?.CACHE_SITES || 'dp-cache-sites',
    'sites',
  );

  const refreshDiversAndSites = useCallback(async () => {
    try {
      const [d, s] = await Promise.all([api.divers.list(), api.sites.list()]);
      setDivers(d);
      setSites(s);
    } catch (err) {
      // Rafraîchissement d'arrière-plan : l'annuaire déjà affiché reste valable.
      console.warn('[DP] rafraîchissement annuaire/sites :', errorMessage(err));
    }
  }, [setDivers, setSites]);

  useEffect(() => {
    const onClubChanged = () => {
      setDivers([]);
      setSites([]);
      refreshDiversAndSites();
    };
    window.addEventListener('dp:clubChanged', onClubChanged);
    return () => window.removeEventListener('dp:clubChanged', onClubChanged);
  }, [setDivers, setSites, refreshDiversAndSites]);

  return { divers, setDivers, diversLoaded, sites, setSites, sitesLoaded, refreshDiversAndSites };
}
