const KEY = 'chatclerk-alerts'

/** Browsers only offer notifications on https and on this same machine. */
export const alertsSupported = 'Notification' in window && isSecureContext
export const alertsOn = () => alertsSupported && Notification.permission === 'granted' && localStorage.getItem(KEY) === 'on'

/** Asks for permission if needed. Returns whether alerts are now on. */
export async function setAlerts(on: boolean) {
  localStorage.setItem(KEY, on && await Notification.requestPermission() === 'granted' ? 'on' : 'off')
  return alertsOn()
}

export function alertTeam(title: string, body: string) {
  if (!alertsOn()) return
  try {
    const notification = new Notification(title, { body, icon: document.querySelector<HTMLLinkElement>('link[rel=icon]')?.href })
    notification.onclick = () => { focus(); location.hash = 'conversations'; notification.close() }
  } catch { /* Chrome on Android has the API but refuses to use it here: the sound still plays. */ }
  const audio = new AudioContext()
  const volume = audio.createGain()
  const tone = audio.createOscillator()
  tone.connect(volume).connect(audio.destination)
  tone.frequency.setValueAtTime(660, 0)
  tone.frequency.setValueAtTime(880, audio.currentTime + 0.15)
  volume.gain.setValueAtTime(0.15, audio.currentTime)
  volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.5)
  tone.start()
  tone.stop(audio.currentTime + 0.5)
  tone.onended = () => void audio.close()
}
