import { Module } from "@nestjs/common";
import { EffectiveLanguageService } from "./effective-language.service.ts";

/**
 * Preferences feature module (FR-UI-02, FR-WM-03; [018-curation-text-studio] T024). The routes for user and notebook
 * preferences join in US7 (T080); other feature modules import it for the effective output language.
 */
@Module({
  providers: [EffectiveLanguageService],
  exports: [EffectiveLanguageService],
})
export class PreferencesModule {}
