import { ActionFormData } from '@minecraft/server-ui';
import { CONFIG, MENU_MSG } from '../../constants/game.js';
import { refreshPlayerCaches } from '../../features/cache/CacheManager.js';
import { teleportToSpawn } from '../../features/team/TeleportManager.js';
import { go, setNav } from '../../shared/MenuRouter.js';
import { showForm } from '../../shared/ShowForm.js';

export function openMainMenu(player) {
   if (!player?.isValid) return;
   refreshPlayerCaches();

   const form = new ActionFormData();
   form.title(CONFIG.title);
   form.body(MENU_MSG.mainMenuBody);
   form.button('Spawn', 'textures/ui/icons/icon_mashupworld');
   form.button('Team', 'textures/ui/icons/icon_multiplayer');
   form.button('Features', 'textures/ui/creative_icon');
   form.button('Credits', 'textures/ui/icon_book_writable');
   form.button('Ranks', 'textures/ui/village_hero_effect');

   if (player.hasTag(CONFIG.adminTag)) {
      form.button('Admin', 'textures/ui/Add-Ons_Side-Nav_Icon_24x24');
   }

   showForm(player, form, 'Menu', 'openMainMenu form error').then((res) => {
      if (!res) return;
      switch (res.selection) {
         case 0:
            teleportToSpawn(player);
            break;
         case 1:
            go(player, 'team');
            break;
         case 2:
            go(player, 'features');
            break;
         case 3:
            go(player, 'credits');
            break;
         case 4:
            go(player, 'ranks');
            break;
         case 5:
            if (player.hasTag(CONFIG.adminTag)) go(player, 'admin');
            break;
      }
   });
}

setNav('main', openMainMenu);
