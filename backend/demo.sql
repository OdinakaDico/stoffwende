INSERT INTO suppliers VALUES
(1,'Westfaden Textiles','Mönchengladbach'),
(2,'Südweberei Studio','Augsburg'),
(3,'Neckar Stoffwerk','Stuttgart');
INSERT INTO fabrics (id,supplier_id,name,fabric_type,colour,composition,price_cents_per_metre,available_metres,minimum_order_metres,width_cm,pickup,delivery_from_metres) VALUES
(1,1,'Everyday indigo denim','Denim','Indigo','100% cotton',320,84,3,150,1,3),
(2,2,'Soft camel coating','Coat fabric','Camel','70% wool, 30% polyester',480,32,5,148,1,5),
(3,3,'Sage cotton twill','Cotton','Sage','98% cotton, 2% elastane',240,120,2,145,1,2);
