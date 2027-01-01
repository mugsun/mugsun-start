package com.mugsun.start.generator;

import java.io.IOException;
import java.io.StringReader;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.TransformerException;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;

import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.web.MugsunRequestException;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;
import org.xml.sax.helpers.DefaultHandler;

/** 只改写 project/modules，插件配置中同名元素不属于 Maven reactor。 */
final class BootReactor {

	private BootReactor() {
	}

	static void rewrite(VirtualProject project, String prefix, List<String> expected, List<String> excludedDirs) {
		String path = prefix + "pom.xml";
		String source = project.readText(path);
		if (source == null) {
			throw MugsunRequestException.templateUnavailable();
		}
		try {
			var factory = DocumentBuilderFactory.newDefaultNSInstance();
			factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
			factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
			factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
			factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
			factory.setExpandEntityReferences(false);
			factory.setXIncludeAware(false);
			var parser = factory.newDocumentBuilder();
			parser.setErrorHandler(new DefaultHandler());
			var doc = parser.parse(new InputSource(new StringReader(source)));
			Element modules = modules(doc.getDocumentElement());
			for (String name : names(modules)) {
				if (!expected.contains(name) && !excludedDirs.contains(name + "/")) {
					throw MugsunRequestException.templateUnavailable();
				}
			}
			modules.setTextContent("");
			for (String name : expected) {
				modules.appendChild(doc.createTextNode("\n\t\t"));
				String qualified = modules.getPrefix() == null ? "module" : modules.getPrefix() + ":module";
				Element module = doc.createElementNS(modules.getNamespaceURI(), qualified);
				module.setTextContent(name);
				modules.appendChild(module);
			}
			modules.appendChild(doc.createTextNode("\n\t"));

			var transformers = TransformerFactory.newDefaultInstance();
			transformers.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
			transformers.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
			transformers.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
			var writer = transformers.newTransformer();
			writer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, "yes");
			var output = new StringWriter();
			writer.transform(new DOMSource(doc), new StreamResult(output));
			String pom = output + "\n";

			// 校验实际交付的 XML。虚拟工程没有独立目录条目，子 POM 路径同时证明目录存在。
			var delivered = parser.parse(new InputSource(new StringReader(pom)));
			var declared = names(modules(delivered.getDocumentElement()));
			if (!declared.equals(expected) || declared.stream().anyMatch(name -> excludedDirs.contains(name + "/")
					|| !project.contains(prefix + name + "/pom.xml"))
					|| excludedDirs.stream().anyMatch(dir -> project.contains(prefix + dir + "pom.xml"))) {
				throw MugsunRequestException.templateUnavailable();
			}
			project.putText(path, pom);
			project.addKeyFile(path);
		}
		catch (ParserConfigurationException | IOException | SAXException | TransformerException ex) {
			throw MugsunRequestException.templateUnavailable();
		}
	}

	private static Element modules(Element root) {
		if (!"project".equals(root.getLocalName())) {
			throw MugsunRequestException.templateUnavailable();
		}
		var sections = root.getElementsByTagNameNS(root.getNamespaceURI(), "modules");
		Element direct = null;
		for (int i = 0; i < sections.getLength(); i++) {
			Element section = (Element) sections.item(i);
			Node parent = section.getParentNode();
			if (parent == root && direct == null) {
				direct = section;
			}
			else if (parent == root || "profile".equals(parent.getLocalName())) {
				// 激活 profile 不能重新引入已排除的模块。
				throw MugsunRequestException.templateUnavailable();
			}
		}
		if (direct == null) {
			throw MugsunRequestException.templateUnavailable();
		}
		return direct;
	}

	private static List<String> names(Element modules) {
		List<String> names = new ArrayList<>();
		for (Node node = modules.getFirstChild(); node != null; node = node.getNextSibling()) {
			if (node.getNodeType() == Node.COMMENT_NODE || (node.getNodeType() == Node.TEXT_NODE
					&& node.getTextContent().isBlank())) {
				continue;
			}
			if (!(node instanceof Element child) || !"module".equals(child.getLocalName())
					|| !Objects.equals(child.getNamespaceURI(), modules.getNamespaceURI())
					|| child.getElementsByTagName("*").getLength() != 0) {
				throw MugsunRequestException.templateUnavailable();
			}
			String name = child.getTextContent().strip();
			if (name.isEmpty() || names.contains(name)) {
				throw MugsunRequestException.templateUnavailable();
			}
			names.add(name);
		}
		return names;
	}

}
