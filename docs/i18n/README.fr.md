# Number Suite

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Tiếng Việt](README.vi.md) · [العربية](README.ar.md)

Number Suite affiche des numéros pour les titres, légendes, renvois, notes de bas de page et notes de fin dans Obsidian. L’affichage seul ne modifie pas Markdown. L’écriture des numéros dans un fichier est une opération distincte.

Ceci est un **guide abrégé** pour les tâches courantes. Les détails sur H7–H9, les liens entre légendes et objets, les références stables ainsi que les notes de bas de page et de fin figurent dans les guides approfondis en [anglais](../advanced.md) ou en [chinois simplifié](../advanced.zh-CN.md).

<!-- section: installation -->
## Installation

Obsidian 1.12.7 ou plus récent est requis, sur ordinateur ou Android. Le fonctionnement sous iOS n’est pas encore vérifié.

1. Dans Paramètres → Modules complémentaires → Parcourir, recherchez Number Suite, installez-le et activez-le.
2. Pour une installation manuelle, téléchargez le ZIP de la version depuis [GitHub Releases](https://github.com/ZHYX91/obsidian-number-suite/releases), puis placez le dossier extrait `number-suite` dans `.obsidian/plugins/`. Vous pouvez aussi placer `main.js`, `manifest.json` et `styles.css` de la même version dans `.obsidian/plugins/number-suite/`.
3. Rechargez Obsidian et activez le module. Ne mélangez pas les fichiers de versions différentes.

**Mise à jour manuelle :** Dans le dossier existant du module, remplacez uniquement `main.js`, `manifest.json` et `styles.css` par les fichiers d’une même version. Conservez `data.json` pour garder vos réglages. Conservez aussi les fichiers `recovery.json`, `recovery.pending.json` et `recovery.initial.json`, s’ils existent : ils contiennent les données d’annulation et de restauration des traitements par lot. Ne les écrasez pas et ne les supprimez pas lors de la mise à jour.

<!-- section: quick-start -->
## Démarrage rapide

Ouvrez une note Markdown, puis lancez **Ouvrir les réglages de la note actuelle** depuis la palette de commandes. Le panneau de la note actuelle s’ouvre même si le ruban est masqué.

1. Dans **Paramètres → Number Suite → Numérotation des titres**, activez **« Afficher les numéros virtuels »**.
2. Ouvrez l’aperçu en direct ou le mode Lecture. Les numéros apparaissent près des titres, sans modifier le texte enregistré.
3. Pour enregistrer les numéros dans Markdown, ouvrez la note en mode édition. Dans la barre latérale, sélectionnez « **Modifier le texte** », puis « **Écrire les numéros dans la note actuelle** ». Vérifiez l’aperçu avant d’appliquer les modifications.

Les choix propres à une note sont enregistrés dans ses Properties ; l’affichage lui-même ne réécrit pas les titres. L’aperçu regroupe les changements et avertissements par fichier, avec leurs nombres. Dépliez un fichier et chargez la suite pour tout examiner. Désactiver le module arrête les nouvelles écritures de traitement par lot et d’annulation ; une écriture déjà lancée peut se terminer. Si le retour en arrière ne peut pas être effectué sans écraser une modification, conservez les fichiers `recovery.json`, `recovery.pending.json` et `recovery.initial.json` présents dans le dossier du module et vérifiez les notes.

Lancez **Ouvrir la carte des titres** pour parcourir la note. Activez **Réorganiser la structure** pour réordonner les sections. Pour placer une section entière sous un autre titre, activez **Affichage et apparence → Autoriser le changement de titre parent** (désactivé par défaut). Déposez-la au centre du titre voulu ou choisissez la destination avec **Déplacer la section**. Cette modification du Markdown peut être annulée.

<!-- section: captions -->
## Légendes et renvois

Au-dessus d’une image, d’un tableau, d’une formule isolée ou d’un bloc de code, ajoutez une ligne commençant par `Figure:`, `Table:`, `Equation:` ou `Code:`. Ces mots-clés restent en anglais. Les légendes peuvent afficher un numéro. Les renvois au sein de la même note utilisent `@[[#Titre]]`. Utilisez `@[[#^block-id]]` si l’identifiant du bloc appartient à un titre ou à une légende. Obsidian ouvre les liens vers des paragraphes ordinaires comme d’habitude. Les notes de bas de page `[^id]` et les notes de fin `[^endnote:id]` sont numérotées séparément.

Par défaut, les légendes sont numérotées dans toute la note. Vous pouvez recommencer à chaque titre du niveau choisi, par exemple **Figure 1.2-1**.

```markdown
Figure: Architecture

![[architecture.png]]
```

Déplacer une légende ou corriger la casse de son mot-clé conserve ses identifiants de bloc, sur la même ligne ou sur les lignes suivantes. Les références de bloc existantes restent rattachées à cette légende.

La numérotation des liens ordinaires vers un titre de la même note (par exemple `[[#Plan]]`) s’active séparément et est désactivée par défaut. « Copier le renvoi » réutilise un identifiant de bloc existant. Si un nouvel identifiant est nécessaire, vérifiez la modification dans l’aperçu avant l’écriture. `[^footnote:id]` suit la même numérotation que `[^id]` pour les notes de bas de page.

<!-- section: numbering -->
## Styles et sécurité des fichiers

Plusieurs styles sont proposés : hiérarchique, exemples administratifs et juridiques chinois, ainsi que des formes traditionnelles chinoises, japonaises, coréennes et arabo-indiennes. Changer la langue ne change pas automatiquement le style. Sélectionner un style ne modifie pas Markdown. L’écriture, la suppression ou la renumérotation des titres, la création de légendes ou d’identifiants de renvoi peuvent modifier un fichier. Vérifiez l’aperçu et sauvegardez vos notes : les liens vers les titres peuvent être affectés. Les niveaux de titre 7 à 9 sont une extension.

L’ajout de marqueurs invisibles U+2060 lors de l’écriture des numéros est expérimental et désactivé par défaut. Le nettoyage permet de retirer les marqueurs seuls en conservant les numéros visibles. « Tout rétablir » efface les réglages Number Suite propres à cette note, qui reprend les réglages globaux. Ses autres propriétés sont conservées.

<!-- section: settings -->
## Où régler les options

Les réglages du traitement par lot se trouvent dans **Écriture et nettoyage**, ceux des liens dans **Liens et références** et l’apparence des numéros dans **Affichage et apparence**.

<!-- section: limitations -->
## Portée et limites

- Un fichier Markdown utilise un seul style de numérotation. Les légendes et les renvois restent également limités au même fichier.
- Les titres et légendes placés dans les listes, citations, exemples de code, blocs HTML ou frontmatter ne sont pas numérotés. Les notes et renvois dans le texte ordinaire des listes restent utilisables.
- Pour Structural Tables, l’action de légende exige de vérifier le fichier, le texte source et sa plage. Un élément désactivé explique les cas d’ancienne version ou de tableau non pris en charge. Ajoutez ou modifiez alors la légende en mode source.

<!-- section: privacy-and-support -->
## Confidentialité et aide

Le module fonctionne localement, sans réseau ni télémétrie. L’affichage seul ne modifie pas les notes. Vérifiez l’aperçu avant d’écrire, supprimer ou recalculer les numéros. Modifier le texte d’un titre peut affecter les liens existants. Pour signaler un problème, indiquez les versions, les étapes et un petit exemple Markdown sans contenu privé.

[Guide complet en anglais](../../README.md) · [Signaler un problème](https://github.com/ZHYX91/obsidian-number-suite/issues/new/choose) · [Licence MIT](../../LICENSE)
