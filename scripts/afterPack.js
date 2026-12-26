// electron-builder afterPack 钩子：
// 在未配置付费 Apple 开发者证书时，对 macOS .app 执行规范的 ad-hoc 深度重签，
// 修复 Info.plist 未绑定与 Sealed Resources 缺失导致的残缺签名问题。
const path = require('path');
const { execFileSync } = require('child_process');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin' || process.platform !== 'darwin') {
    return;
  }
  // 若已配置正式签名证书（非 null），交由 electron-builder 默认流程签名
  const macIdentity = context.packager.platformSpecificBuildOptions?.identity;
  if (macIdentity && macIdentity !== '-') {
    return;
  }

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);
  const appId = context.packager.appInfo.id || 'edu.qdnpc.tripexpense';

  console.log(`  • ad-hoc re-signing macOS bundle  app=${appPath} id=${appId}`);
  // 清除可能存在的扩展属性（如外置磁盘 FinderInfo），避免 codesign 报 resource fork 错误
  try {
    execFileSync('/usr/bin/xattr', ['-cr', appPath], { stdio: 'inherit' });
  } catch {
    /* ignore */
  }
  execFileSync(
    '/usr/bin/codesign',
    ['--force', '--deep', '--sign', '-', '--identifier', appId, appPath],
    { stdio: 'inherit' }
  );
  execFileSync(
    '/usr/bin/codesign',
    ['--verify', '--deep', '--strict', appPath],
    { stdio: 'inherit' }
  );
  console.log(`  • verified ad-hoc signature       app=${appName}`);
};
