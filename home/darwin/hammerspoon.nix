{
  config,
  ...
}: {
  home.file = {
    "${config.home.homeDirectory}/.hammerspoon".source =
      config.lib.file.mkOutOfStoreSymlink "${config.dotfiles.path}/hammerspoon";
  };

  # Hammerspoon 2 (JavaScript) needs macOS 27. Cutover steps: dotfiles/hammerspoon2/README.md
  xdg.configFile."Hammerspoon2".source =
    config.lib.file.mkOutOfStoreSymlink "${config.dotfiles.path}/hammerspoon2";
}
