import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  ActionLogRecord,
  ComplianceAlertRecord,
  DriverRecord,
  ExtractedDocumentRecord,
  TripRecord,
  VehicleRecord,
} from '../../shared/types.ts';
import { buildSampleFleetSeed } from './sampleData.ts';

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

const ensuredProfilePromises = new Map<string, Promise<void>>();

export async function ensureUserProfile(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
}): Promise<void> {
  const existingPromise = ensuredProfilePromises.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    const path = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    const email = (user.email || 'user@fr8connectionchat.local').slice(0, 200);
    const displayName = (
      user.displayName ||
      user.email?.split('@')[0] ||
      'Dispatcher'
    ).slice(0, 120);

    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        await setDoc(userRef, {
          uid: user.uid,
          email,
          displayName,
          createdAt: new Date().toISOString(),
        });
      } else {
        const data = snap.data() as { email?: string; displayName?: string };
        if (data.email !== email || data.displayName !== displayName) {
          await updateDoc(userRef, { email, displayName });
        }
      }
    } catch (error) {
      ensuredProfilePromises.delete(user.uid);
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  })();

  ensuredProfilePromises.set(user.uid, promise);
  return promise;
}

export interface FleetSnapshotData {
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  trips: TripRecord[];
  documents: ExtractedDocumentRecord[];
  complianceAlerts: ComplianceAlertRecord[];
  actionLogs: ActionLogRecord[];
}

export async function fetchFleetData(ownerId: string): Promise<FleetSnapshotData> {
  const fetchCollection = async <T,>(name: string): Promise<T[]> => {
    try {
      const q = query(collection(db, name), where('ownerId', '==', ownerId), limit(50));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as T);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, name);
    }
  };

  const [vehicles, drivers, trips, documents, complianceAlerts, actionLogs] =
    await Promise.all([
      fetchCollection<VehicleRecord>('vehicles'),
      fetchCollection<DriverRecord>('drivers'),
      fetchCollection<TripRecord>('trips'),
      fetchCollection<ExtractedDocumentRecord>('documents'),
      fetchCollection<ComplianceAlertRecord>('complianceAlerts'),
      fetchCollection<ActionLogRecord>('actionLogs'),
    ]);

  actionLogs.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  documents.sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  complianceAlerts.sort((a, b) => a.daysRemaining - b.daysRemaining);

  return { vehicles, drivers, trips, documents, complianceAlerts, actionLogs };
}

export async function seedSampleFleet(ownerId: string): Promise<FleetSnapshotData> {
  const seed = buildSampleFleetSeed(ownerId);
  try {
    const batch = writeBatch(db);
    seed.vehicles.forEach((v) => batch.set(doc(db, 'vehicles', v.id), stripUndefined(v)));
    seed.drivers.forEach((d) => batch.set(doc(db, 'drivers', d.id), stripUndefined(d)));
    seed.trips.forEach((t) => batch.set(doc(db, 'trips', t.id), stripUndefined(t)));
    seed.documents.forEach((docRec) =>
      batch.set(doc(db, 'documents', docRec.id), stripUndefined(docRec))
    );
    seed.alerts.forEach((a) =>
      batch.set(doc(db, 'complianceAlerts', a.id), stripUndefined(a))
    );
    seed.actionLogs.forEach((l) =>
      batch.set(doc(db, 'actionLogs', l.id), stripUndefined(l))
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_seed_fleet');
  }
  return {
    vehicles: seed.vehicles,
    drivers: seed.drivers,
    trips: seed.trips,
    documents: seed.documents,
    complianceAlerts: seed.alerts,
    actionLogs: seed.actionLogs,
  };
}

export async function saveDocumentRecord(record: ExtractedDocumentRecord): Promise<void> {
  const path = `documents/${record.id}`;
  try {
    await setDoc(doc(db, 'documents', record.id), stripUndefined(record));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateDocumentRecord(
  docId: string,
  patch: Partial<ExtractedDocumentRecord>
): Promise<void> {
  const path = `documents/${docId}`;
  try {
    await updateDoc(doc(db, 'documents', docId), stripUndefined(patch));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTripRecord(
  tripId: string,
  patch: Partial<TripRecord>
): Promise<void> {
  const path = `trips/${tripId}`;
  try {
    await updateDoc(doc(db, 'trips', tripId), stripUndefined(patch));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateComplianceAlert(
  alertId: string,
  patch: Partial<ComplianceAlertRecord>
): Promise<void> {
  const path = `complianceAlerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'complianceAlerts', alertId), stripUndefined(patch));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateVehicleRecord(
  vehicleId: string,
  patch: Partial<VehicleRecord>
): Promise<void> {
  const path = `vehicles/${vehicleId}`;
  try {
    await updateDoc(doc(db, 'vehicles', vehicleId), stripUndefined(patch));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDriverRecord(
  driverId: string,
  patch: Partial<DriverRecord>
): Promise<void> {
  const path = `drivers/${driverId}`;
  try {
    await updateDoc(doc(db, 'drivers', driverId), stripUndefined(patch));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function appendActionLog(entry: ActionLogRecord): Promise<void> {
  const path = `actionLogs/${entry.id}`;
  try {
    await setDoc(doc(db, 'actionLogs', entry.id), stripUndefined({
      ...entry,
      summary: entry.summary.slice(0, 300),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveVehicleRecord(record: VehicleRecord): Promise<void> {
  const path = `vehicles/${record.id}`;
  try {
    await setDoc(doc(db, 'vehicles', record.id), stripUndefined(record));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveDriverRecord(record: DriverRecord): Promise<void> {
  const path = `drivers/${record.id}`;
  try {
    await setDoc(doc(db, 'drivers', record.id), stripUndefined(record));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveTripRecord(record: TripRecord): Promise<void> {
  const path = `trips/${record.id}`;
  try {
    await setDoc(doc(db, 'trips', record.id), stripUndefined(record));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function upsertComplianceAlert(
  alert: ComplianceAlertRecord,
  existsAlready: boolean
): Promise<void> {
  const path = `complianceAlerts/${alert.id}`;
  try {
    if (existsAlready) {
      await updateDoc(
        doc(db, 'complianceAlerts', alert.id),
        stripUndefined({
          status: alert.status,
          expiryDate: alert.expiryDate,
          daysRemaining: alert.daysRemaining,
          tier: alert.tier,
          whatsappAlertCard: alert.whatsappAlertCard,
        })
      );
    } else {
      await setDoc(doc(db, 'complianceAlerts', alert.id), stripUndefined(alert));
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existsAlready ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

