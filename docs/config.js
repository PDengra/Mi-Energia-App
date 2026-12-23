// The public portfolio always runs offline/demo. For a private deployment,
// use your own HTTPS origin, validated identity gateway and OAuth client.
export const config = Object.freeze({
  demoOnly: true,
  googleClientId: '',
  useBackend: false,
});
