import { app, core } from 'photoshop';

export async function getPathsAndPoints() {
  const activeDoc = app.activeDocument;

  if (!activeDoc) {
    console.error("No active document found");
    return;
  }

  for (const pathItem of activeDoc.pathItems) {
    console.log(`Path Item: ${pathItem.name}`);
    for (const subPathItem of pathItem.subPathItems) {
      console.log(`  Sub Path:`);
      for (const pathPoint of subPathItem.pathPoints) {
        console.log(`    Point Type: ${pathPoint.kind}`);
        console.log(`      X: ${pathPoint.anchor[0]}`);
        console.log(`      Y: ${pathPoint.anchor[1]}`);
        console.log(`  leftX : ${pathPoint.leftDirection[0]}`);
        console.log(`      Y: ${pathPoint.leftDirection[1]}`);
        console.log(` rightX: ${pathPoint.rightDirection[0]}`);
        console.log(`      Y: ${pathPoint.rightDirection[1]}`);
      }
    }
  }
}

