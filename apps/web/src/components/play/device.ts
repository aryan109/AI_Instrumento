/** a phone, or a device with little memory or few cores, where drawing the 3D view live may stutter */
export function isLightDevice(nav: { deviceMemory?: number; hardwareConcurrency?: number; maxTouchPoints?: number }, width: number): boolean {
  return (nav.deviceMemory ?? 8) <= 4 || (nav.hardwareConcurrency ?? 8) <= 4 || ((nav.maxTouchPoints ?? 0) > 0 && width < 700);
}
