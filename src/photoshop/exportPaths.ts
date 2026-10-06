import { app, core } from 'photoshop';
const executeAsModal = require("photoshop").core.executeAsModal;

export async function exportPaths(activeDoc, folder) {

  if (!activeDoc) {
    console.error("No active document found");
    return;
  }

    const xDiff = -(app.activeDocument.width-1920)/2
    const yDiff = -(app.activeDocument.height-1280)/2

    await executeAsModal(async() =>{
      for ( const layer of activeDoc.layers){
        if (!layer.selected) {
           layer.selected = true;
         }
      }}, {"commandName": "select all layers"});
      //activeDoc.pathItems.forEach(item => console.log(item));
      console.log("### length of pathItems", activeDoc.pathItems.length)
      for (const pathItem of activeDoc.pathItems) {
        console.log(`Path Item: ${pathItem.name}`);
        let suffix = "_closed"
        for (const subPathItem of pathItem.subPathItems) {
          console.log(`  Sub Path:`);
          try{
            console.log(subPathItem.operation, subPathItem.closed )
            if ( subPathItem.operation ==  "xor" || subPathItem.closed == false ){
                suffix = "_open"
            }
          }catch(e){
            console.log(e)
          }

          try{
            const file = await folder.createFile(pathItem.name.replace(/\s+/g,'_')+ suffix+ ".json",{overwrite: true});
            let pathPoints = []
            for (const pathPoint of subPathItem.pathPoints) {
              pathPoints.push([
                pathPoint.anchor[0]+ xDiff,
                pathPoint.anchor[1]+ yDiff,
                pathPoint.leftDirection[0]+ xDiff,
                pathPoint.leftDirection[1]+ yDiff,
                pathPoint.rightDirection[0]+ xDiff,
                pathPoint.rightDirection[1]+ yDiff
              ])
              // console.log(`    Point Type: ${pathPoint.kind}`);
              // console.log(`      X: ${pathPoint.anchor[0]}`);
              // console.log(`      Y: ${pathPoint.anchor[1]}`);
              // console.log(`  leftX : ${pathPoint.leftDirection[0]}`);
              // console.log(`      Y: ${pathPoint.leftDirection[1]}`);
              // console.log(` rightX: ${pathPoint.rightDirection[0]}`);
              // console.log(`      Y: ${pathPoint.rightDirection[1]}`);
            }
            var result = JSON.stringify(pathPoints);
            console.log("", result.length)
            await file.write(result);
          }catch(e) {
            console.log(e)
          }
        }
      }
}


