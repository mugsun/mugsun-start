package com.mugsun.start.generator;

import java.io.StringReader;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.List;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.mugsun.start.web.MugsunRequestException;
import org.yaml.snakeyaml.DumperOptions;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;
import org.yaml.snakeyaml.error.YAMLException;
import org.yaml.snakeyaml.nodes.MappingNode;
import org.yaml.snakeyaml.nodes.Node;
import org.yaml.snakeyaml.nodes.NodeTuple;
import org.yaml.snakeyaml.nodes.ScalarNode;
import org.yaml.snakeyaml.nodes.SequenceNode;
import org.yaml.snakeyaml.nodes.Tag;
import org.yaml.snakeyaml.representer.Representer;

/** 在 YAML 节点层改写，保留其他配置的标量类型、注释和后续 profile 文档。 */
final class DialectImports {

	private static final String DIALECT = "optional:classpath:mugsun-dialect.yml";

	static final String APPLICATION = "mugsun-boot-core/src/main/resources/application.yml";

	// 完整输入相同才能复用已回读校验的结果。按字符数限制源文档与输出的驻留空间。
	private static final Cache<String, String> VERIFIED = Caffeine.newBuilder()
			.maximumWeight(2 * 1024 * 1024)
			.weigher((String input, String result) -> input.length() + result.length())
			.build();

	private DialectImports() {
	}

	static String inject(String source) {
		return VERIFIED.get(source, DialectImports::rewrite);
	}

	private static String rewrite(String source) {
		var loader = new LoaderOptions();
		loader.setAllowDuplicateKeys(false);
		loader.setProcessComments(true);
		var format = new DumperOptions();
		format.setProcessComments(true);
		format.setSplitLines(false);
		var yaml = new Yaml(new SafeConstructor(loader), new Representer(format), format, loader);
		try {
			List<Node> docs = new ArrayList<>();
			yaml.composeAll(new StringReader(source)).forEach(docs::add);
			if (docs.isEmpty()) {
				docs.add(mapping());
			}
			else if (Tag.COMMENT.equals(docs.getFirst().getTag()) || Tag.NULL.equals(docs.getFirst().getTag())) {
				Node empty = docs.set(0, mapping());
				docs.getFirst().setBlockComments(empty.getBlockComments());
			}
			var target = locate(docs.getFirst(), true);
			var imports = locations(target.value());
			imports.removeIf(DIALECT::equals);
			// Spring Boot 后导入的配置优先。保留公共默认值在前，本地配置在后。
			int index = 0;
			while (index < imports.size() && !imports.get(index).endsWith("/application-local.yml")) {
				index++;
			}
			imports.add(index, DIALECT);
			List<Node> nodes = new ArrayList<>();
			imports.forEach(location -> nodes.add(text(location)));
			target.set(new SequenceNode(Tag.SEQ, nodes, DumperOptions.FlowStyle.BLOCK));

			var output = new StringWriter();
			for (Node doc : docs) {
				if (doc != docs.getFirst()) {
					output.append("---\n");
				}
				yaml.serialize(doc, output);
			}
			String result = output.toString();
			var parsed = yaml.composeAll(new StringReader(result)).iterator();
			if (!parsed.hasNext() || !locations(locate(parsed.next(), false).value()).equals(imports)) {
				throw MugsunRequestException.templateUnavailable();
			}
			while (parsed.hasNext()) {
				parsed.next();
			}
			return result;
		}
		catch (YAMLException ex) {
			throw MugsunRequestException.templateUnavailable();
		}
	}

	private static List<String> locations(Node value) {
		List<String> result = new ArrayList<>();
		if (value == null || Tag.NULL.equals(value.getTag())) {
			return result;
		}
		List<Node> items = value instanceof SequenceNode sequence ? sequence.getValue() : List.of(value);
		for (Node item : items) {
			if (!(item instanceof ScalarNode scalar) || !Tag.STR.equals(item.getTag())) {
				throw MugsunRequestException.templateUnavailable();
			}
			for (String location : scalar.getValue().split(",")) {
				if (!location.isBlank()) {
					result.add(location.strip());
				}
			}
		}
		return result;
	}

	private static Field locate(Node root, boolean create) {
		if (!(root instanceof MappingNode map)) {
			throw MugsunRequestException.templateUnavailable();
		}
		// Spring 同时接受扁平键和嵌套键。沿已有路径写入，拒绝重复定义同一属性。
		var matches = new ArrayList<Field>();
		find(map, "spring.config.import", matches);
		if (matches.size() == 1) {
			return matches.getFirst();
		}
		if (!matches.isEmpty() || !create) {
			throw MugsunRequestException.templateUnavailable();
		}
		Field flatConfig = new Field(map, "spring.config");
		if (flatConfig.value() != null) {
			return new Field(flatConfig.child(), "import");
		}
		MappingNode spring = new Field(map, "spring").child();
		return new Field(new Field(spring, "config").child(), "import");
	}

	private static void find(MappingNode map, String path, List<Field> matches) {
		var field = new Field(map, path);
		if (field.value() != null) {
			matches.add(field);
		}
		for (int i = path.indexOf('.'); i >= 0; i = path.indexOf('.', i + 1)) {
			Node child = new Field(map, path.substring(0, i)).value();
			if (child instanceof MappingNode nested) {
				find(nested, path.substring(i + 1), matches);
			}
		}
	}

	private record Field(MappingNode map, String key) {

		private boolean matches(NodeTuple tuple) {
			return tuple.getKeyNode() instanceof ScalarNode name && this.key.equals(name.getValue());
		}

		Node value() {
			Node found = null;
			for (NodeTuple tuple : this.map.getValue()) {
				if (matches(tuple)) {
					if (found != null) {
						throw MugsunRequestException.templateUnavailable();
					}
					found = tuple.getValueNode();
				}
			}
			return found;
		}

		MappingNode child() {
			Node child = value();
			if (child == null || Tag.NULL.equals(child.getTag())) {
				MappingNode created = mapping();
				set(created);
				return created;
			}
			if (child instanceof MappingNode nested) {
				return nested;
			}
			throw MugsunRequestException.templateUnavailable();
		}

		void set(Node value) {
			var fields = this.map.getValue();
			for (int i = 0; i < fields.size(); i++) {
				var tuple = fields.get(i);
				if (matches(tuple)) {
					// 块序列的行尾注释放在 import: 后，避免被序列末尾吞掉。
					var valueComments = tuple.getValueNode().getInLineComments();
					if (value instanceof SequenceNode && valueComments != null && !valueComments.isEmpty()) {
						var comments = new ArrayList<>(valueComments);
						var keyComments = tuple.getKeyNode().getInLineComments();
						if (keyComments != null) {
							comments.addAll(0, keyComments);
						}
						tuple.getKeyNode().setInLineComments(comments);
					}
					fields.set(i, new NodeTuple(tuple.getKeyNode(), value));
					return;
				}
			}
			fields.add(new NodeTuple(text(this.key), value));
		}
	}

	private static MappingNode mapping() {
		return new MappingNode(Tag.MAP, new ArrayList<>(), DumperOptions.FlowStyle.BLOCK);
	}

	private static ScalarNode text(String text) {
		return new ScalarNode(Tag.STR, text, null, null, DumperOptions.ScalarStyle.PLAIN);
	}

}
