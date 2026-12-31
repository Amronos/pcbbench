{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs =
    { nixpkgs, flake-utils, ... }:
    flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = import nixpkgs {
          inherit system;
          # gerbv still needs gtk2, which nixpkgs marks broken ahead of removing it.
          config.problems.handlers."gtk+".broken = "ignore";
        };
      in
      {
        formatter = pkgs.nixfmt-tree;

        devShells.simulation = pkgs.mkShell {
          packages = with pkgs; [
            bun
            ngspice
          ];
        };

        devShells.default = pkgs.mkShell {
          packages = with pkgs; [
            bun
            commitlint
            gerbv
            imagemagick
            librsvg
            nodejs_26
            prek
            unzip
          ];

          # sharp's prebuilt libvips, used by the site, links against libstdc++.
          LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib ];
        };
      }
    );
}
