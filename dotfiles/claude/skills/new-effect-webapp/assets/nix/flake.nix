{
  description = "__PROJECT__ development shell (Node 24, pnpm from packageManager)";

  inputs = {
    # Nixpkgs 26.05 is the last release that supports x86_64-darwin (Intel Macs), so every system
    # pins a 26.05 branch. The -darwin branch is the one Hydra tests and caches for macOS.
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    nixpkgs-darwin.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";
  };

  outputs =
    { nixpkgs, nixpkgs-darwin, ... }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];

      # pnpm must match `packageManager` in package.json. Nixpkgs lags behind pnpm releases, so the
      # shell takes the official release binary. When package.json bumps pnpm, update `version` and
      # the four hashes (`sh <skill>/scripts/pnpm-release-hashes.sh <version>` prints them);
      # `nix flake check` fails until the two versions agree.
      pnpmRelease = {
        version = "__PNPM_VERSION__";
        assets = {
          aarch64-darwin = {
            name = "darwin-arm64";
            sha256 = "__PNPM_SHA256_DARWIN_ARM64__";
          };
          x86_64-darwin = {
            name = "darwin-x64";
            sha256 = "__PNPM_SHA256_DARWIN_X64__";
          };
          # The musl builds are statically linked, so they also run on NixOS without patching.
          aarch64-linux = {
            name = "linux-arm64-musl";
            sha256 = "__PNPM_SHA256_LINUX_ARM64_MUSL__";
          };
          x86_64-linux = {
            name = "linux-x64-musl";
            sha256 = "__PNPM_SHA256_LINUX_X64_MUSL__";
          };
        };
      };

      packageManager = (builtins.fromJSON (builtins.readFile ./package.json)).packageManager;

      pkgsFor =
        system:
        import (if nixpkgs.lib.hasSuffix "darwin" system then nixpkgs-darwin else nixpkgs) {
          inherit system;
        };

      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f (pkgsFor system));

      mkPnpm =
        pkgs:
        let
          asset = pnpmRelease.assets.${pkgs.stdenv.hostPlatform.system};
        in
        pkgs.stdenvNoCC.mkDerivation {
          pname = "pnpm";
          inherit (pnpmRelease) version;
          src = pkgs.fetchurl {
            url = "https://github.com/pnpm/pnpm/releases/download/v${pnpmRelease.version}/pnpm-${asset.name}.tar.gz";
            inherit (asset) sha256;
          };
          sourceRoot = ".";
          nativeBuildInputs = [ pkgs.makeWrapper ];
          # Keep the upstream binary byte for byte (stripping would break the macOS code signature).
          dontStrip = true;
          dontPatchELF = true;
          installPhase = ''
            runHook preInstall
            mkdir -p $out/libexec/pnpm $out/bin
            cp -R pnpm dist $out/libexec/pnpm/
            ln -s $out/libexec/pnpm/pnpm $out/bin/pnpm
            ln -s $out/libexec/pnpm/pnpm $out/bin/pn
            makeWrapper $out/libexec/pnpm/pnpm $out/bin/pnpx --add-flags dlx
            ln -s $out/bin/pnpx $out/bin/pnx
            runHook postInstall
          '';
          meta = {
            description = "pnpm ${pnpmRelease.version} (official release binary)";
            homepage = "https://pnpm.io/";
            license = pkgs.lib.licenses.mit;
            mainProgram = "pnpm";
            platforms = systems;
            sourceProvenance = [ pkgs.lib.sourceTypes.binaryNativeCode ];
          };
        };
    in
    {
      packages = forAllSystems (pkgs: {
        pnpm = mkPnpm pkgs;
      });

      devShells = forAllSystems (pkgs: {
        default =
          pkgs.lib.warnIf (packageManager != "pnpm@${pnpmRelease.version}")
            "package.json has packageManager ${packageManager}, but flake.nix pins pnpm ${pnpmRelease.version}; update pnpmRelease"
            pkgs.mkShellNoCC
            {
              packages = [
                pkgs.nodejs_24
                (mkPnpm pkgs)
                pkgs.git
                pkgs.gh
                pkgs.openssl
                pkgs.shellcheck
                pkgs.jq
                # Add the project's own tools here (sqlite, image tools…); flake.lock pins them.
              ];

              # Playwright browsers do not come from Nix: `pnpm exec playwright install` downloads them to
              # the usual per-user cache. The shell sets no PLAYWRIGHT_* variable, so that keeps working.
            };
      });

      checks = forAllSystems (pkgs: {
        # Fails when package.json's packageManager and the pinned pnpm drift apart.
        pnpm-matches-package-manager =
          assert
            packageManager == "pnpm@${pnpmRelease.version}"
            || throw "package.json has packageManager ${packageManager}, flake.nix pins pnpm ${pnpmRelease.version}";
          pkgs.runCommand "pnpm-matches-package-manager" { } ''
            export HOME=$TMPDIR
            ${pkgs.lib.getExe (mkPnpm pkgs)} --version | grep -qx '${pnpmRelease.version}'
            touch $out
          '';
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
