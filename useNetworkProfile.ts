import { useCallback, useEffect, useMemo, useState } from 'react';

export type DataSaverMode = 'auto' | 'on' | 'off';

interface NetworkInformationLike extends EventTarget {
  type?: string;
  effectiveType?: 'slow-2g' | '2g' | '3g' | '4g' | string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

const DATA_SAVER_STORAGE_KEY = 'vibelife_data_saver_mode_v1';

function getNavigatorConnection(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

function readStoredDataSaverMode(): DataSaverMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(DATA_SAVER_STORAGE_KEY);
    if (raw === 'on' || raw === 'off' || raw === 'auto') return raw;
  } catch {
    // Ignore storage read restrictions
  }
  return 'auto';
}

export function useNetworkProfile() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [dataSaverMode, setDataSaverModeState] = useState<DataSaverMode>(
    readStoredDataSaverMode
  );
  const [connMeta, setConnMeta] = useState<{
    type?: string;
    effectiveType?: string;
    saveData: boolean;
    downlink?: number;
  }>(() => {
    const conn = getNavigatorConnection();
    return {
      type: conn?.type,
      effectiveType: conn?.effectiveType,
      saveData: Boolean(conn?.saveData),
      downlink: conn?.downlink,
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const conn = getNavigatorConnection();
    const syncConn = () => {
      if (!conn) return;
      setConnMeta({
        type: conn.type,
        effectiveType: conn.effectiveType,
        saveData: Boolean(conn.saveData),
        downlink: conn.downlink,
      });
    };

    conn?.addEventListener?.('change', syncConn);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      conn?.removeEventListener?.('change', syncConn);
    };
  }, []);

  const setDataSaverMode = useCallback((mode: DataSaverMode) => {
    setDataSaverModeState(mode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(DATA_SAVER_STORAGE_KEY, mode);
      } catch {
        // Ignore storage write restrictions
      }
    }
  }, []);

  const isCellular = connMeta.type === 'cellular';
  const effectiveType = connMeta.effectiveType || '';
  const isSlowConnection =
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    effectiveType === '3g' ||
    (typeof connMeta.downlink === 'number' && connMeta.downlink > 0 && connMeta.downlink < 1.5);

  const isDataSaverActive = useMemo(() => {
    if (dataSaverMode === 'on') return true;
    if (dataSaverMode === 'off') return false;
    return connMeta.saveData || isCellular || isSlowConnection;
  }, [dataSaverMode, connMeta.saveData, isCellular, isSlowConnection]);

  const networkLabel = useMemo(() => {
    if (!isOnline) return 'Offline · Cached';
    if (isCellular && effectiveType) {
      return `Cellular · ${effectiveType.toUpperCase()}`;
    }
    if (isCellular) return 'Cellular Data';
    if (effectiveType === '2g' || effectiveType === 'slow-2g' || effectiveType === '3g') {
      return `Mobile · ${effectiveType.toUpperCase()}`;
    }
    if (dataSaverMode === 'on' || connMeta.saveData) {
      return 'Data Saver';
    }
    if (connMeta.type === 'wifi' || connMeta.type === 'ethernet') {
      return 'Wi-Fi / Broadband';
    }
    return isDataSaverActive ? 'Cellular Saver' : 'Connected';
  }, [isOnline, isCellular, effectiveType, dataSaverMode, connMeta.saveData, connMeta.type, isDataSaverActive]);

  return {
    isOnline,
    isCellular,
    effectiveType,
    browserSaveData: connMeta.saveData,
    dataSaverMode,
    setDataSaverMode,
    isDataSaverActive,
    networkLabel,
  };
}
