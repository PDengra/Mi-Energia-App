// The Google GIS token client must be started directly by a user gesture.
export function isIOSStandalone(nav, media, userAgent = nav?.userAgent || '') {
  const isiOS = /iPhone|iPad|iPod/i.test(userAgent) || (nav?.platform === 'MacIntel' && nav?.maxTouchPoints > 1);
  return isiOS && (nav?.standalone === true || !!media?.('(display-mode: standalone)')?.matches);
}
export function oauthErrorMessage(type) {
  switch(type){
    case 'popup_failed_to_open': return 'Google no pudo abrir su ventana de autorización.';
    case 'popup_closed': return 'La ventana de Google se cerró antes de completar la conexión.';
    case 'access_denied': return 'No se concedió permiso de lectura de Gmail.';
    case 'timeout': return 'Google no ha devuelto la autorización. Si ves una pantalla en blanco, ciérrala y vuelve a Mi Energía.';
    case 'invalid_client': return 'Google no reconoce el Client ID. Pulsa Usar ID configurado.';
    case 'origin_mismatch': return 'Google no reconoce el origen autorizado de Mi Energía.';
    default: return 'No se pudo completar la autorización de Google.';
  }
}
