{
  config,
  flake,
  ...
}: let
  link = config.lib.file.mkOutOfStoreSymlink;
in {
  # The review agents and gates (effect-ts-enforcer, naming, ...) live in bb-plugins'
  # background-audits/review, shared with the bb plugin. Linked live from the checkout.
  imports = [flake.inputs.bb-plugins.homeManagerModules.review-agents];
  programs.bb-review-agents = {
    enable = true;
    livePath = "${config.home.homeDirectory}/GIT/bb-plugins";
  };

  home.file = {
    # Stored under a neutral name in the repo so no agent automation picks it
    # up there; the symlink restores the name Claude Code expects.
    ".claude/CLAUDE.md".source = link "${config.dotfiles.path}/claude/global-instructions.md";
    ".claude/settings.json".source = link "${config.dotfiles.path}/claude/settings.json";
    ".claude/statusline-command.sh".source = link "${config.dotfiles.path}/claude/statusline-command.sh";
    # Only these hooks are ours; herdr-agent-state.sh is written and updated by
    # herdr's integration, so the hooks directory itself stays unmanaged.
    ".claude/hooks/check-npm.mjs".source = link "${config.dotfiles.path}/claude/hooks/check-npm.mjs";
    ".claude/skills/explain-diff/SKILL.md".source = link "${config.dotfiles.path}/claude/skills/explain-diff/SKILL.md";
    ".claude/skills/new-effect-webapp".source = link "${config.dotfiles.path}/claude/skills/new-effect-webapp";
    ".agents/.skill-lock.json".source = link "${config.dotfiles.path}/claude/skill-lock.json";
  };
}
