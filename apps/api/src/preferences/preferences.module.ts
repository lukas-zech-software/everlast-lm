import { Module } from "@nestjs/common";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { EffectiveLanguageService } from "./effective-language.service.ts";
import { PreferencesController } from "./preferences.controller.ts";
import { PreferencesService } from "./preferences.service.ts";

/**
 * Preferences feature module (FR-UI-02, FR-WM-03; [018-curation-text-studio] T024, T080): user and notebook
 * preference routes; other feature modules import it for the effective output language.
 */
@Module({
  imports: [NotebooksModule],
  controllers: [PreferencesController],
  providers: [EffectiveLanguageService, PreferencesService],
  exports: [EffectiveLanguageService],
})
export class PreferencesModule {}
