/**
 * The fork's installer: the same app under its own version and file name, with
 * the extras (voice phrases, Claude Code hooks, guide) beside AVATAR.exe.
 *
 * Same appId on purpose: both installers put AVATAR in one folder, so this one
 * replaces the original cleanly instead of mixing files with it.
 */
const { build, version } = require('./package.json');

const forkVersion = `${version}-fork.1`;

module.exports = {
  ...build,
  extraMetadata: { version: forkVersion, homepage: 'https://github.com/Alexsey0013/avatar' },
  extraFiles: [{ from: '../extras', to: 'extras' }],
  win: { ...build.win, artifactName: 'AVATAR-Fork-Setup-${version}.${ext}' },
};
