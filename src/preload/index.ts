import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC } from '../shared/ipc'
import type {
  Capabilities,
  ImportFileResult,
  PetApi,
  PetCommand,
  PetPack,
  PetSettings,
  PetSummary,
  RemoveBackgroundResult,
  SavePetResult,
  UndoResult
} from '../shared/types'

const api: PetApi = {
  getWorkArea: () => ipcRenderer.invoke(IPC.workArea),
  setInteractive: (interactive) => ipcRenderer.send(IPC.petInteractive, interactive),
  getActivePet: () => ipcRenderer.invoke(IPC.petsGetActive) as Promise<PetPack | null>,
  listPets: () => ipcRenderer.invoke(IPC.petsList) as Promise<PetSummary[]>,
  savePet: (pack) => ipcRenderer.invoke(IPC.petsSave, pack) as Promise<SavePetResult>,
  activatePet: (id) => ipcRenderer.invoke(IPC.petsActivate, id),
  deletePet: (id) => ipcRenderer.invoke(IPC.petsDelete, id),
  openStudio: () => ipcRenderer.send(IPC.petOpenStudio),
  quit: () => ipcRenderer.send(IPC.petQuit),
  showPetMenu: () => ipcRenderer.send(IPC.petShowMenu),
  getPetSettings: () => ipcRenderer.invoke(IPC.petSettingsGet) as Promise<PetSettings>,
  updatePetSettings: (patch) =>
    ipcRenderer.invoke(IPC.petSettingsUpdate, patch) as Promise<PetSettings>,
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  importDroppedFile: (filePath) =>
    ipcRenderer.invoke(IPC.filesImport, filePath) as Promise<ImportFileResult>,
  undoLastImport: () => ipcRenderer.invoke(IPC.filesUndo) as Promise<UndoResult>,
  openPath: (target) => ipcRenderer.invoke(IPC.filesOpen, target),
  showInFolder: (target) => ipcRenderer.invoke(IPC.filesShow, target),
  removeBackground: (dataUrl) =>
    ipcRenderer.invoke(IPC.aiRemoveBackground, dataUrl) as Promise<RemoveBackgroundResult>,
  getCapabilities: () => ipcRenderer.invoke(IPC.capabilities) as Promise<Capabilities>,
  onPetUpdated: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, pack: PetPack | null) => callback(pack)
    ipcRenderer.on(IPC.petUpdated, listener)
    return () => ipcRenderer.removeListener(IPC.petUpdated, listener)
  },
  onPetCommand: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, command: PetCommand) => callback(command)
    ipcRenderer.on(IPC.petCommand, listener)
    return () => ipcRenderer.removeListener(IPC.petCommand, listener)
  }
}

contextBridge.exposeInMainWorld('petApi', api)
