import { app} from 'photoshop';

const selectLayerById = async (layerID: number) => {
	const actionObject = [
	  {
		_obj: 'select',
		_target: [
		  {
			_ref: 'layer',
			_id: layerID,
		  },
		],
		makeVisible: false,
		layerID: [layerID],
		_isCommand: false,
	  },
	];
	await app.batchPlay(actionObject, {});
};

function findEntry(layers, target){
  for(const layer of layers){
    // console.log("@", layer.name, target)
    if (layer.name == target ){
      return layer
    }
  }
}

const getLayerGroupsByName = async(targets) =>{
  const ret = [];
  for(const target of targets){
    // console.log("#1", target);
    let entries = app.activeDocument.layers;
    const paths = target.split(".")
    // console.log("#2", paths)
    if (paths.length > 1){
      let entry
      for (var i=0;i<paths.length;i++){
          // console.log("--------", paths[i])
          let parent = paths[i];
          entry = findEntry(entries, parent);
          // console.log("kind", entry.kind);
          if(entry.kind == "group"){
            entries = entry.layers
          }
      }
      ret.push(entry);

    }else{
      const entry = findEntry(entries, target);
      if (entry){
        ret.push(entry);
      }
    }
  }
  return ret;

}

export {selectLayerById, getLayerGroupsByName}
