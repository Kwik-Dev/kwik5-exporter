const { entrypoints } = require("uxp");

const {showAlert} = require("./showAlert.js");
import {runCLI} from "./e2e.test"
// import {runCLI} from "./colorCode.test"


/*
entrypoints.setup({
    commands: {
        showAlert: () => showAlert(),
        jest:() => runCLI()
    },
})
*/

//runCLI();

export {showAlert, runCLI }
