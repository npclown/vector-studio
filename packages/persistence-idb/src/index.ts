export { PERSISTENCE_ERROR_CODES, type PersistenceErrorCode, type StoreFailure } from './codes.js';
export {
  DATABASE_VERSION,
  DEFAULT_DATABASE_NAME,
  DEFAULT_KEY,
  OBJECT_STORE_NAME,
  listDocumentKeys,
  openDocumentStore,
  type ClearResult,
  type DocumentStore,
  type DocumentStoreOptions,
  type KeysResult,
  type OpenResult,
  type ReadResult,
  type WriteResult,
} from './store.js';
export {
  openVersionStore,
  type AddVersionResult,
  type NewVersion,
  type OpenVersionsResult,
  type ReadVersionResult,
  type SameVersionResult,
  type VersionsResult,
  type VersionStore,
  type VersionStoreOptions,
  type VersionTextResult,
} from './versions.js';
export {
  MAX_VERSION_NAME_LENGTH,
  MAX_VERSIONS,
  type ClearOptions,
  type TakenVersions,
  type VersionInfo,
} from './version-layout.js';
export {
  createAutosave,
  DEFAULT_DELAY_MS,
  DEFAULT_MAX_WAIT_MS,
  type Autosave,
  type AutosaveOptions,
  type AutosaveTimers,
} from './autosave.js';
