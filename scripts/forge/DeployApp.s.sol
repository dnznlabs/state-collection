// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {App} from "../../src/App.sol";

/// forge script scripts/forge/DeployApp.s.sol --rpc-url $RPC --broadcast
/// env: OWNER (required, no default), APP_VERSION (default v1.0)
contract DeployApp is Script {
    function run() external {
        // Required rather than defaulted. `vm.envOr("OWNER", msg.sender)` is read here, before
        // `vm.startBroadcast()`, so it resolves to Foundry's DEFAULT_SENDER and not to the
        // broadcaster: an unset OWNER handed the contract to an address nobody holds. A missing
        // value now fails before any transaction. `mk/10-forge.mk` defaults it to SENDER so
        // `make deploy` keeps working on a dev chain.
        address owner = vm.envAddress("OWNER");
        string memory ver = vm.envOr("APP_VERSION", string("v1.0"));

        vm.startBroadcast();
        App app = new App(owner, ver);
        vm.stopBroadcast();

        console.log("App", address(app));
    }
}
