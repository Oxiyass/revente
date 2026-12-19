// Assemble le robot en un seul fichier à coller dans Google Apps Script :
//   node robot/build.js   ->   robot/robot-revente.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const robot = read('robot/robot.js');
const version = (robot.match(/ROBOT_VERSION = '([^']+)'/) || [])[1] || '?';
const out = [
  '// Robot Revente ' + version + ' — copie TOUT ce fichier dans un projet Google Apps Script (script.google.com),',
  '// puis choisis la fonction « installer » et touche « Exécuter ». Mode d\'emploi : app Revente › Réglages › Robot.',
  '',
  robot,
  '',
  '/* ======================================================================',
  '   Calculs et lecture des annonces (identiques à l\'app Revente)',
  '   ====================================================================== */',
  read('js/calc.js'),
  '',
  read('js/parser.js'),
  '',
].join('\n');
fs.writeFileSync(path.join(__dirname, 'robot-revente.js'), out);
console.log('robot/robot-revente.js', out.length, 'caractères, version', version);
