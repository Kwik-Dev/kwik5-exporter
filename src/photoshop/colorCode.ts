import { app, core } from 'photoshop';

// https://github.com/simonhenke/photoshop-types/blob/5d513f21f14e54e16acdc377e1efe1b23ed1c921/types/Color.d.ts#L45-L55
// export enum ColorName {
//   none = 'none',
//   yellowColor = 'yellowColor',
//   red = 'red',
//   orange = 'orange',
//   green = 'green',
//   blue = 'blue',
//   violet = 'violet',
//   gray = 'gray',
//   black = 'black',
// }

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

const getColorCodeByID = async (layers) => {
  const props = []
  if (layers){
    for (const layer of layers){

      let layerProperties =
      { _obj: "get",
          _target: {_ref: [
          {_ref: "layer", _id: layer.id}]},
          extendedReference: [["name", "layerID", "opacity", "color"]],
          options: {failOnMissingProperty:false, failOnMissingElement: false}
      };

      props.push(layerProperties)
    }
  }else{
     props[0] = { _obj: "multiGet",
      _target: {_ref: [{_ref: "document", _enum: "ordinal"}]},
      extendedReference: [["name", "layerID", "opacity", "color"], {_obj: "layer", index:1, count:2}],
      options: {failOnMissingProperty:false, failOnMissingElement: false}
    };
  }
  return await app.batchPlay(props, {});
};

const setColorCodeByID = async (layers, color:string) => {
  // console.log("setColorCode")
  const props = []
  for (const layer of layers){
    const id = layer.id?layer.id:layer._id;
    // console.log ("", id)
    const layerProperties =
    {
        "_obj": "set",
        "_target": [
          {
              "_ref": "layer",
              "_id": id
          }
        ],
        "to": {
          "_obj": "layer",
          "color": {
              "_enum": "color",
              "_value": color
          }
        },
        "_isCommand": true
    }
    props.push(layerProperties)
  }
  await core.executeAsModal(
    async () => {

        await app.batchPlay(props, {modalBehavior: 'execute' });
      },
    { commandName: `Layer Color Code` }
  )
};

export { selectLayerById, getColorCodeByID, setColorCodeByID}
