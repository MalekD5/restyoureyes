/** A freedesktop.org autostart entry, which every major Linux desktop reads at login. */
function desktopEntry(program, args) {
  const quoted = program.replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Rest Your Eyes',
    'Comment=Reminds you to follow the 20-20-20 rule',
    `Exec="${quoted}" ${args.join(' ')}`,
    'Icon=restyoureyes',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

module.exports = { desktopEntry };
