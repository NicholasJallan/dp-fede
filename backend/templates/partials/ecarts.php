<?php
// Écarts aux règles d'une plongée réellement effectuée, relevés à l'archivage
// (dives.ecarts). Attend $ecarts (list<string>) et $h (échappement HTML).
if (!empty($ecarts)): ?>
  <h2>Écarts relevés à l'archivage</h2>
  <div style="font-size:12px;padding:8px 10px;border:2px solid #b45309;border-radius:4px;">
    <div>La plongée a été effectuée avec les écarts suivants aux règles applicables :</div>
    <?php foreach ($ecarts as $ecart): ?>
      <div>• <b><?= $h($ecart) ?></b></div>
    <?php endforeach; ?>
  </div>
<?php endif;
