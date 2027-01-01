{
  description = "Danielo's Nix configuration for macOS (test change)";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

    # Theme many apps with catppucin
    # catppuccin.url = "github:catppuccin/nix";

    # Flake parts
    flake-parts.url = "github:hercules-ci/flake-parts";

    # Darwin-specific inputs
    nix-darwin = {
      url = "github:LnL7/nix-darwin/master";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # Home Manager
    home-manager = {
      url = "github:nix-community/home-manager";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # Software inputs
    nix-index-database.url = "github:nix-community/nix-index-database";
    nix-index-database.inputs.nixpkgs.follows = "nixpkgs";
    nixvim.url = "github:nix-community/nixvim";
    nixvim.inputs.nixpkgs.follows = "nixpkgs";
    nixvim.inputs.flake-parts.follows = "flake-parts";
    herdr.url = "github:ogulcancelik/herdr";
    herdr.inputs.nixpkgs.follows = "nixpkgs";
    # Review agents and gates shared by Claude Code and the bb background-audits plugin
    bb-plugins.url = "github:danielo515/bb-plugins";
    bb-plugins.inputs.nixpkgs.follows = "nixpkgs";
  };

  outputs = inputs @ {
    self,
    nixpkgs,
    flake-parts,
    nix-darwin,
    home-manager,
    ...
  }: let
    # Define common variables
    username = "danielo";
    useremail = "rdanielo@gmail.com";
  in
    flake-parts.lib.mkFlake {inherit inputs;} {
      systems = ["aarch64-darwin" "x86_64-darwin" "x86_64-linux" "aarch64-linux"];

      perSystem = {
        system,
        pkgs,
        lib,
        ...
      }: {
        # Formatter for each system
        formatter = pkgs.alejandra;

        # Development shells
        # This is the shell that gets activated when you run `nix develop` on this folder
        devShells.default = pkgs.mkShell {
          buildInputs = [
            # If you want something to be available when using direnv, add it here
            pkgs.nixd
            pkgs.just
            pkgs.alejandra
            pkgs.bun
          ];
        };

        # Custom packages
        packages =
          import ./pkgs {inherit pkgs;}
          // {
            # Set repo-cloner as the default package
            default = pkgs.callPackage ./pkgs/repo-cloner {};
            hola = pkgs.writeShellApplication {
              name = "hola";
              text = ''echo "Hola, mundo!" '';
            };
          };
      };

      flake = {
        # Darwin configurations
        darwinConfigurations = let
          # Common special arguments for all configurations
          commonSpecialArgs = {inherit username useremail;};

          # Host configurations
          darwinHosts = {
            "Danielos-MacBook-Pro" = {
              system = "aarch64-darwin";
              hostPath = ./hosts/macbook;
            };
            # Add more macOS hosts here as needed
            # "Danielos-iMac" = {
            #   system = "aarch64-darwin";
            #   hostPath = ./hosts/imac;
            # };
          };

          # Function to create a Darwin configuration
          mkDarwinConfig = hostname: hostConfig:
            nix-darwin.lib.darwinSystem {
              system = hostConfig.system;
              specialArgs =
                commonSpecialArgs
                // {
                  hostname = hostname;
                  system = hostConfig.system;
                  isDarwin = true;
                };
              modules = [
                # Host-specific configuration
                hostConfig.hostPath
                # Include home-manager module
                home-manager.darwinModules.home-manager
                {
                  # Home Manager configuration
                  home-manager.useGlobalPkgs = true;
                  home-manager.useUserPackages = true;
                  home-manager.extraSpecialArgs =
                    commonSpecialArgs
                    // {
                      isDarwin = true;
                      flake = self;
                    };
                  home-manager.users.${username} = import ./home;
                  home-manager.backupFileExtension = "home-bk";
                }
              ];
            };
        in
          builtins.mapAttrs mkDarwinConfig darwinHosts;

        # Standalone home-manager configurations
        homeConfigurations = let
          # Function to create standalone home-manager configuration
          mkHomeConfig = system: isDarwin:
            home-manager.lib.homeManagerConfiguration {
              pkgs = nixpkgs.legacyPackages.${system};
              modules = [./home];
              extraSpecialArgs = {
                inherit system isDarwin username useremail;
                flake = self;
              };
            };
        in {
          # Darwin standalone home configuration
          "${username}-darwin" = mkHomeConfig "aarch64-darwin" true;

          # Linux standalone home configuration; dotfiles.path defaults to
          # ~/.config/home-manager/dotfiles (see home/dotfiles.nix)
          "${username}-linux" = mkHomeConfig "x86_64-linux" false;
          "${username}-linux-arm" = mkHomeConfig "aarch64-linux" false;
        };
      };
    };
}
