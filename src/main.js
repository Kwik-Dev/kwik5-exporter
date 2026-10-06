import App from "./App";
const manifest = require("../plugin/manifest.json");

import { entrypoints } from "uxp";
//panel
import PanelController from "./controllers/PanelController"
//for jest tests
import {showAlert} from "./tests/showAlert"
//import {runCLI} from "./tests/colorCode.test"
// import {runCLI} from "./tests/e2e.test"


const main = async() => {
	const args = { panels: {
		[manifest.entrypoints[0].id]:PanelController(<App />, {})
	},

  plugin: {
    create() {
        console.log("Plugin has been loaded, plugin.create has been triggered.");
    },
    destroy() {
        return new Promise(function (resolve, reject) {
            console.log("Plugin has been loaded, plugin.create has been triggered.");
            resolve();
        });
    }
  },

  // commands: {
  // //   showAlert: () => showAlert(),
  //    jest:() => runCLI()
  // },
}
	entrypoints.setup(args)
}

main()

