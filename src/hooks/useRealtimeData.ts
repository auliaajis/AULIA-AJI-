import { useState, useEffect, useCallback } from 'react';
import { 
  collection, 
  getDocs,
  getDocsFromServer,
  query, 
  orderBy,
  where
} from 'firebase/firestore';
import { db, SYNC_MAP, saveToFirestore, softDeleteFromFirestore, saveBulkToFirestore, isQuotaExceeded, getCurrentUserSchoolIdSync } from '../utils/firestoreSync';
import { matchesSchoolOrLegacy, isLegacyUnassignedRecord, isValidSchoolId } from '../utils/schoolConfig';
import { getDeletedIds, registerDeletedId } from '../utils/deletionTracker';
import { isDummyRecord } from '../utils/purgeDummyData';

/**
 * Universal One-Shot Server Hook for Firebase Firestore Collections (Hemat Kuota)
 *
 * Features:
 * - One-time server read (getDocsFromServer) — NO background onSnapshot listeners
 * - Refreshes via internal window event broadcasts (`bk_realtime_sync`)
 * - Strict school scope without making localStorage primary source for students
 */
export function useRealtimeData<T = any>(
  keyOrCollectionName: string,
  initialFallback: T[] = [],
  sortField?: string,
  sortDirection: 'asc' | 'desc' = 'desc'
): [
  T[],
  (newData: T[] | ((prev: T[]) => T[])) => void,
  {
    saveItem: (item: T) => Promise<void>;
    deleteItem: (id: string) => Promise<void>;
    saveAll: (items: T[]) => Promise<void>;
    isRealtimeActive: boolean;
  }
] {
  const isLocalKey = keyOrCollectionName.startsWith('bk_');
  const localKey = isLocalKey 
    ? keyOrCollectionName 
    : Object.keys(SYNC_MAP).find(k => SYNC_MAP[k] === keyOrCollectionName) || `bk_${keyOrCollectionName}`;
  const colName = SYNC_MAP[localKey] || keyOrCollectionName.replace(/^bk_/, '');
  const isStudentsCollection = colName === 'students' || localKey === 'bk_students';

  // Non-students UI prefs may read fast local cache; students MUST NEVER rely on localStorage as primary source
  const [data, setData] = useState<T[]>(() => {
    if (isStudentsCollection) {
      return initialFallback;
    }
    try {
      const saved = localStorage.getItem(localKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const deletedSet = new Set(getDeletedIds());
          const schoolIdUser = getCurrentUserSchoolIdSync();
          if (!isValidSchoolId(schoolIdUser)) return initialFallback;
          return parsed.filter(
            (item: any) =>
              item?.isDeleted !== true &&
              !deletedSet.has(String(item?.id)) &&
              !isDummyRecord(item, localKey) &&
              matchesSchoolOrLegacy(item, schoolIdUser)
          );
        }
      }
    } catch (e) {
      console.warn(`Error reading initial local cache for [${localKey}]:`, e);
    }
    return initialFallback;
  });

  const [isRealtimeActive, setIsRealtimeActive] = useState<boolean>(false);

  // 2. One-Shot Server Fetch (getDocsFromServer — Zero onSnapshot listener)
  useEffect(() => {
    if (isQuotaExceeded) {
      setIsRealtimeActive(false);
      return;
    }

    let isDisposed = false;

    const processSnapshot = (snapshot: any) => {
      if (isDisposed) return;
      const schoolIdUser = getCurrentUserSchoolIdSync();
      if (!isValidSchoolId(schoolIdUser)) return;
      const deletedSet = new Set(getDeletedIds());
      const remoteList: T[] = [];

      snapshot.forEach((docSnap: any) => {
        const rawItem = { id: docSnap.id, ...docSnap.data() } as any;
        if (!rawItem || !rawItem.id) return;
        if (rawItem.isDeleted === true) {
          registerDeletedId(String(rawItem.id));
          return;
        }
        if (deletedSet.has(String(rawItem.id)) || isDummyRecord(rawItem, localKey)) {
          return;
        }
        if (!matchesSchoolOrLegacy(rawItem, schoolIdUser)) {
          return;
        }
        const isUnassigned = isLegacyUnassignedRecord(rawItem);
        const item = isUnassigned ? { ...rawItem, isLegacyUnmigrated: true } : rawItem;
        remoteList.push(item);
      });

      setData(remoteList);
      if (!isStudentsCollection) {
        try {
          localStorage.setItem(localKey, JSON.stringify(remoteList));
        } catch {}
      }
      window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: localKey, data: remoteList } }));
      setIsRealtimeActive(true);
    };

    const loadOnceFromServer = async () => {
      try {
        const schoolIdUser = getCurrentUserSchoolIdSync();
        if (!isValidSchoolId(schoolIdUser)) {
          if (!isDisposed) setIsRealtimeActive(false);
          return;
        }
        const colRef = collection(db, colName);
        let q: any = query(colRef, where('schoolId', '==', schoolIdUser));
        if (sortField) {
          try {
            q = query(colRef, where('schoolId', '==', schoolIdUser), orderBy(sortField, sortDirection));
          } catch {
            q = query(colRef, where('schoolId', '==', schoolIdUser));
          }
        }

        const snap = await getDocsFromServer(q).catch(async () => {
          const fallbackQ = query(colRef, where('schoolId', '==', schoolIdUser));
          return getDocsFromServer(fallbackQ).catch(() => getDocs(fallbackQ));
        });

        processSnapshot(snap);
      } catch (err) {
        if (!isDisposed) {
          console.warn(`Server fetch error for [${colName}]:`, err);
          setIsRealtimeActive(false);
        }
      }
    };

    loadOnceFromServer();

    return () => {
      isDisposed = true;
    };
  }, [colName, localKey, sortField, sortDirection, isStudentsCollection]);

  // 3. Listen to internal broadcast events for instant cross-component synchronization
  useEffect(() => {
    const handleBroadcast = (e: any) => {
      if (e?.detail?.key === localKey && Array.isArray(e.detail.data)) {
        setData(e.detail.data);
      }
    };

    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === localKey && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setData(parsed);
          }
        } catch (err) {}
      }
    };

    window.addEventListener('bk_realtime_sync', handleBroadcast);
    window.addEventListener('storage', handleStorageEvent);

    return () => {
      window.removeEventListener('bk_realtime_sync', handleBroadcast);
      window.removeEventListener('storage', handleStorageEvent);
    };
  }, [localKey]);

  // 4. State Setter Helper with LocalStorage & Event synchronization
  const updateData = useCallback((newDataOrUpdater: T[] | ((prev: T[]) => T[])) => {
    setData((prev) => {
      const next = typeof newDataOrUpdater === 'function' ? (newDataOrUpdater as any)(prev) : newDataOrUpdater;
      if (Array.isArray(next)) {
        localStorage.setItem(localKey, JSON.stringify(next));
        saveBulkToFirestore(localKey, next);
        window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: localKey, data: next } }));
        window.dispatchEvent(new Event('storage'));
      }
      return next;
    });
  }, [localKey]);

  // 5. Individual Item Save (Optimistic + Direct Server Push)
  const saveItem = useCallback(async (item: T) => {
    const targetItem = item as any;
    if (!targetItem || !targetItem.id) return;

    setData((prev) => {
      const index = prev.findIndex((i: any) => String(i.id) === String(targetItem.id));
      let updated: T[];
      if (index !== -1) {
        updated = [...prev];
        updated[index] = { ...prev[index], ...targetItem };
      } else {
        updated = [targetItem, ...prev];
      }
      localStorage.setItem(localKey, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: localKey, data: updated } }));
      return updated;
    });

    await saveToFirestore(localKey, targetItem);
  }, [localKey]);

  // 6. Individual Item Delete (Optimistic Soft Delete + Direct Server Push)
  const deleteItem = useCallback(async (id: string) => {
    if (!id) return;

    let deletedSnapshot: any = id;
    setData((prev) => {
      const target = prev.find((i: any) => String(i.id) === String(id));
      if (target) deletedSnapshot = target;
      const updated = prev.filter((i: any) => String(i.id) !== String(id));
      localStorage.setItem(localKey, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: localKey, data: updated } }));
      return updated;
    });

    await softDeleteFromFirestore(localKey, deletedSnapshot);
  }, [localKey]);

  // 7. Bulk Save
  const saveAll = useCallback(async (items: T[]) => {
    updateData(items);
  }, [updateData]);

  return [data, updateData, { saveItem, deleteItem, saveAll, isRealtimeActive }];
}

export default useRealtimeData;
