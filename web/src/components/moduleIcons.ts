import type { Component } from 'vue'
import {
  Box,
  Cellphone,
  Cloudy,
  Connection,
  Cpu,
  DataAnalysis,
  Document,
  EditPen,
  FolderOpened,
  Grid,
  Lock,
  MagicStick,
  MapLocation,
  Monitor,
  Setting,
  Share
} from '@element-plus/icons-vue'

export const MODULE_ICONS: Readonly<Record<string, Component>> = {
  system: Setting,
  security: Lock,
  audit: Document,
  file: FolderOpened,
  flow: Share,
  lowcode: EditPen,
  open: Connection,
  ops: Monitor,
  map: MapLocation,
  track: DataAnalysis,
  ai: MagicStick
}

export const PROJECT_TYPE_ICONS: Readonly<Record<string, Component>> = {
  fullstack: Grid,
  backend: Cpu,
  'starter-service': Box,
  'mobile-app': Cellphone,
  cloud: Cloudy
}

export const DEFAULT_MODULE_ICON: Component = Box

export function moduleIcon(name?: string | null): Component {
  return (name && Object.prototype.hasOwnProperty.call(MODULE_ICONS, name) && MODULE_ICONS[name]) || DEFAULT_MODULE_ICON
}

export function projectTypeIcon(id?: string | null): Component {
  return (id && Object.prototype.hasOwnProperty.call(PROJECT_TYPE_ICONS, id) && PROJECT_TYPE_ICONS[id]) || DEFAULT_MODULE_ICON
}
